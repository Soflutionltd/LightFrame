/**
 * LIGHTFRAME — Mode aperçu du site public.
 *
 * En aperçu, le site affiche les brouillons (pages, styles, menus) au lieu de la
 * version en ligne. Deux façons d'y entrer, mémorisées par le cookie `lf_preview`
 * pour que la navigation d'une page à l'autre reste en aperçu :
 *   - administrateur connecté : `?lf-preview=1` (cookie de session, valeur `admin`) ;
 *   - lien partagé `/lf-preview/<jeton>` : jeton signé HMAC, limité à un site et
 *     à une date d'expiration. Changer BETTER_AUTH_SECRET invalide tous les liens.
 * `?lf-preview=0` quitte l'aperçu.
 *
 * Un lien ne s'enregistre nulle part, donc il ne se retire pas un par un : le site garde l'instant
 * de son dernier retrait (`preview_revocations`), et tout lien fabriqué avant lui est refusé.
 */
import { env } from 'cloudflare:workers';
import type { Cookies } from '@sveltejs/kit';
import type { D1Like } from '#lib/db/d1-adapter.js';
import { getServerD1 } from '#lib/db/server.js';

export const PREVIEW_COOKIE = 'lf_preview';
export const PREVIEW_PARAM = 'lf-preview';
export const PREVIEW_LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/**
 * Lien rendu à un assistant IA pour suivre son brouillon dans son propre navigateur : il tient le
 * temps d'une séance de travail, et chaque écriture en rend un neuf. Un lien émis ne se retire
 * pas seul (il est signé, pas enregistré), seulement avec tous ceux du site : sa durée reste courte.
 */
export const ASSISTANT_PREVIEW_TTL_MS = 60 * 60 * 1000;

const ADMIN_VALUE = 'admin';
const encoder = new TextEncoder();

function previewSecret(): string | null {
	const secret = env.BETTER_AUTH_SECRET;
	return typeof secret === 'string' && secret.length >= 32 ? secret : null;
}

function signingKey(secret: string): Promise<CryptoKey> {
	return crypto.subtle.importKey(
		'raw',
		encoder.encode(`lf-preview:${secret}`),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign', 'verify']
	);
}

function toBase64Url(bytes: ArrayBuffer): string {
	return btoa(String.fromCharCode(...new Uint8Array(bytes)))
		.replace(/\+/g, '-')
		.replace(/\//g, '_')
		.replace(/=+$/, '');
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> | null {
	try {
		const bin = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
		const bytes = new Uint8Array(bin.length);
		for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
		return bytes;
	} catch {
		return null;
	}
}

/**
 * Jeton `<siteId>.<expiration en secondes>.<fabrication en millisecondes>.<signature>`. L'instant
 * de fabrication sert au retrait : un lien plus ancien que le dernier retrait du site est refusé.
 */
export async function createPreviewToken(
	siteId: string,
	ttlMs: number = PREVIEW_LINK_TTL_MS
): Promise<{ token: string; expiresAt: Date }> {
	const secret = previewSecret();
	if (!secret) throw new Error('BETTER_AUTH_SECRET manquant : impossible de signer un lien d’aperçu.');
	const issuedAt = Date.now();
	const expiresAt = new Date(issuedAt + ttlMs);
	const payload = `${siteId}.${Math.floor(expiresAt.getTime() / 1000)}.${issuedAt}`;
	const signature = await crypto.subtle.sign('HMAC', await signingKey(secret), encoder.encode(payload));
	return { token: `${payload}.${toBase64Url(signature)}`, expiresAt };
}

/**
 * Expiration du jeton s'il est valide pour ce site, sinon null. `revoked` : derniers retraits du
 * site. Un lien court (durée d'un lien d'assistant au plus) tombe au plus récent des deux, un lien
 * partagé seulement au retrait de tous les liens. Un lien de l'ancien format, sans instant de
 * fabrication, reste accepté tant que le site n'a rien retiré.
 */
export async function verifyPreviewToken(
	token: string,
	siteId: string,
	revoked: PreviewRevocations = NO_REVOCATION
): Promise<Date | null> {
	const secret = previewSecret();
	if (!secret) return null;
	// L'identifiant du site peut contenir des points : il se lit comme préfixe, pas par découpage.
	if (!token.startsWith(`${siteId}.`)) return null;
	const parts = token.slice(siteId.length + 1).split('.');
	if (parts.length !== 2 && parts.length !== 3) return null;
	const [expPart, ...rest] = parts;
	const signaturePart = rest.pop() ?? '';
	const issuedPart = rest[0];
	if (!/^\d{1,12}$/.test(expPart) || (issuedPart !== undefined && !/^\d{1,15}$/.test(issuedPart))) return null;

	const exp = Number(expPart);
	if (exp * 1000 <= Date.now()) return null;
	const signature = fromBase64Url(signaturePart);
	if (!signature) return null;
	const payload = token.slice(0, token.length - signaturePart.length - 1);
	const valid = await crypto.subtle.verify('HMAC', await signingKey(secret), signature, encoder.encode(payload));
	if (!valid) return null;
	if (issuedPart === undefined) {
		// Un lien qui ne dit pas quand il a été fabriqué ne survit à aucun retrait.
		if (revoked.all !== null || revoked.assistant !== null) return null;
		return new Date(exp * 1000);
	}
	const issuedAt = Number(issuedPart);
	const isShort = exp * 1000 - issuedAt <= ASSISTANT_PREVIEW_TTL_MS;
	const cutoff = isShort ? Math.max(revoked.all ?? -Infinity, revoked.assistant ?? -Infinity) : (revoked.all ?? -Infinity);
	// Retiré : tout ce qui a été fabriqué jusqu'à cet instant compris.
	if (issuedAt <= cutoff) return null;
	return new Date(exp * 1000);
}

/** Derniers retraits des liens d'aperçu d'un site, en millisecondes : `all` vaut pour tous, `assistant` pour les liens courts. */
export interface PreviewRevocations {
	all: number | null;
	assistant: number | null;
}

const NO_REVOCATION: PreviewRevocations = { all: null, assistant: null };

// Une date illisible vaut un retrait à l'instant : dans le doute, aucun ancien lien ne passe.
function revocationTime(stored: string | null): number | null {
	if (stored === null) return null;
	const at = Date.parse(stored);
	return Number.isFinite(at) ? at : Date.now();
}

export async function previewRevocations(db: D1Like, siteId: string): Promise<PreviewRevocations> {
	const row = await db
		.prepare('SELECT revoked_at, assistant_revoked_at FROM preview_revocations WHERE site_id = ?')
		.bind(siteId)
		.first<{ revoked_at: string | null; assistant_revoked_at: string | null }>();
	if (!row) return NO_REVOCATION;
	return { all: revocationTime(row.revoked_at), assistant: revocationTime(row.assistant_revoked_at) };
}

/** Retire tous les liens d'aperçu donnés jusqu'ici pour ce site, ceux des personnes comme ceux des assistants. */
export async function revokePreviewLinks(db: D1Like, siteId: string, userId: string | null, now = new Date()): Promise<void> {
	await db
		.prepare(
			`INSERT INTO preview_revocations (site_id, revoked_at, revoked_by) VALUES (?1, ?2, ?3)
			 ON CONFLICT (site_id) DO UPDATE SET revoked_at = excluded.revoked_at, revoked_by = excluded.revoked_by`
		)
		.bind(siteId, now.toISOString(), userId)
		.run();
}

/**
 * Retire les liens courts rendus aux assistants pour ces sites, sans toucher aux liens partagés à
 * des personnes : un assistant écarté ne garde pas ceux qu'il a reçus pendant son travail.
 */
export async function revokeAssistantPreviewLinks(db: D1Like, siteIds: string[], now = new Date()): Promise<void> {
	for (const siteId of siteIds) {
		await db
			.prepare(
				`INSERT INTO preview_revocations (site_id, assistant_revoked_at) VALUES (?1, ?2)
				 ON CONFLICT (site_id) DO UPDATE SET assistant_revoked_at = excluded.assistant_revoked_at`
			)
			.bind(siteId, now.toISOString())
			.run();
	}
}

/** Expiration d'un lien d'aperçu présenté pour ce site, retrait compris, ou null s'il ne vaut plus rien. */
export async function previewLinkAccessUntil(token: string, siteId: string): Promise<Date | null> {
	// La signature et la date d'abord : un jeton faux ou périmé ne coûte pas de lecture en base.
	if (!(await verifyPreviewToken(token, siteId))) return null;
	const db = getServerD1();
	return verifyPreviewToken(token, siteId, db ? await previewRevocations(db, siteId) : NO_REVOCATION);
}

/**
 * Page du site à ouvrir après l'entrée en aperçu (`?to=/chemin`). Tout ce qui n'est pas un chemin
 * de ce site (autre domaine, `//hôte`, barre inversée) retombe sur l'accueil.
 */
export function previewLandingPath(target: string | null): string {
	if (!target || !/^\/(?![/\\])/.test(target)) return '/';
	const base = 'https://site.invalid';
	if (!URL.canParse(target, base)) return '/';
	const resolved = new URL(target, base);
	// Une fois `.` et `..` résolus, `/.//hôte` devient `//hôte` : un seul `/` de tête, toujours.
	if (resolved.origin !== base || resolved.pathname.startsWith('//')) return '/';
	return `${resolved.pathname}${resolved.search}`;
}

export function setPreviewCookie(cookies: Cookies, url: URL, value: string, expires?: Date) {
	cookies.set(PREVIEW_COOKIE, value, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: url.protocol === 'https:',
		...(expires ? { expires } : {})
	});
}

/**
 * Durée d'une connexion d'aperçu ouverte par un membre connecté. Courte : à son terme la page
 * se rebranche, et le droit (session, rôle sur le site) est contrôlé de nouveau.
 */
export const MEMBER_WATCH_MS = 20 * 60 * 1000;

/**
 * Jusqu'à quand cette requête a le droit de voir les brouillons du site (en millisecondes), ou
 * null. Sert à la connexion en direct d'un aperçu, qui se demande par identifiant de page : un
 * compte connecté doit donc être membre du site de cette page (`isMember`), et sa connexion ne
 * dépasse ni sa session ni `MEMBER_WATCH_MS`. Un lien d'aperçu vaut jusqu'à son expiration ou son
 * retrait, par tranches de `MEMBER_WATCH_MS` elles aussi.
 */
export async function previewAccessUntil(
	cookies: Pick<Cookies, 'get'>,
	locals: App.Locals,
	siteId: string,
	isMember: () => Promise<boolean>
): Promise<number | null> {
	const value = cookies.get(PREVIEW_COOKIE);
	if (!value) return null;
	if (value !== ADMIN_VALUE) {
		const until = (await previewLinkAccessUntil(value, siteId))?.getTime();
		// Reconnexion régulière, comme pour un membre : un lien retiré cesse de suivre le brouillon
		// au plus tard à la reconnexion suivante.
		return until === undefined ? null : Math.min(until, Date.now() + MEMBER_WATCH_MS);
	}
	if (!locals.user || !(await isMember())) return null;
	const session = (locals as { session?: { expiresAt?: string | Date } }).session;
	const sessionEnd = session?.expiresAt ? new Date(session.expiresAt).getTime() : Number.NaN;
	if (!Number.isFinite(sessionEnd)) return null;
	return Math.min(Date.now() + MEMBER_WATCH_MS, sessionEnd);
}

interface PreviewEvent {
	url: URL;
	cookies: Cookies;
	locals: App.Locals;
	setHeaders: (headers: Record<string, string>) => void;
}

/**
 * Détermine si la requête est en aperçu pour ce site. Si oui : réponse non
 * indexable, jamais mise en cache, et affichable dans le cadre de l'éditeur.
 */
export async function resolvePreview(event: PreviewEvent, siteId: string): Promise<boolean> {
	const { url, cookies, locals } = event;
	const param = url.searchParams.get(PREVIEW_PARAM);

	if (param === '0') {
		cookies.delete(PREVIEW_COOKIE, { path: '/' });
		return false;
	}

	let active = false;
	if (param === '1' && locals.user) {
		setPreviewCookie(cookies, url, ADMIN_VALUE);
		active = true;
	} else {
		const value = cookies.get(PREVIEW_COOKIE);
		if (value === ADMIN_VALUE) active = Boolean(locals.user);
		else if (value) active = (await previewLinkAccessUntil(value, siteId)) !== null;
	}

	if (active) {
		event.setHeaders({ 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow' });
		locals.lfPreview = true;
	}
	return active;
}
