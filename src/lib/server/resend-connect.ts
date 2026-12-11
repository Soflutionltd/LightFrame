/**
 * LIGHTFRAME — Envoi des e-mails par le compte Resend du propriétaire (bouton « Connecter Resend »).
 *
 * Le propriétaire crée son compte Resend (offre gratuite) ou se connecte, puis autorise le site :
 * OAuth 2.1 avec PKCE, sans clé à copier. Le site se présente à Resend par un document public
 * (`/oauth/resend/client.json`, « Client ID Metadata Document ») servi sur son propre nom : il marche
 * chez n'importe quel hébergeur, sans application à enregistrer chez Resend.
 *
 * Une fois autorisé, le site déclare son domaine chez Resend, écrit les enregistrements DNS quand il
 * en a la main (domaine relié par serveurs de noms dans la flotte), sinon renvoie vers la page du
 * domaine chez Resend qui les écrit en un clic chez les hébergeurs compatibles (Domain Connect).
 *
 * Gardé dans instance_settings :
 *   - `resend_connect` : état visible (client, domaine, enregistrements, statut) ;
 *   - `resend_connect_token` : jetons d'accès et de renouvellement, chiffrés avec le secret de l'instance ;
 *   - `resend_connect_pending` : autorisation en cours (state, vérificateur PKCE), 15 minutes au plus.
 *
 * Le jeton de renouvellement change à chaque usage et l'ancien ne vaut plus : le remplacement est
 * conditionnel (compare-and-swap) pour que deux requêtes simultanées ne cassent pas l'autorisation.
 */
import { decryptSecret, encryptSecret } from '#lib/server/backup/secret.js';
import type { D1Like } from '#lib/db/d1-adapter.js';
import { formatReplyToHeader, type OutgoingMail } from '#lib/server/smtp.js';
import { m } from '#lib/paraglide/messages.js';

const API = 'https://api.resend.com';
/** Émetteur annoncé par https://api.resend.com/.well-known/oauth-authorization-server. */
const ISSUER = 'https://api.resend.com';
const STATE_KEY = 'resend_connect';
const TOKEN_KEY = 'resend_connect_token';
const PENDING_KEY = 'resend_connect_pending';
const PURPOSE = 'resend-oauth';
const SCOPE = 'full_access';
const PENDING_TTL_MS = 15 * 60_000;
/** Un jeton de renouvellement vit 60 jours ; le contrôle horaire le renouvelle bien avant. */
const KEEP_ALIVE_MS = 20 * 86_400_000;
const REGION = 'eu-west-1';
/** Relectures avant de conclure à un accès retiré (le temps qu'un renouvellement concurrent s'écrive). */
const RACE_CHECKS = 5;
const RACE_WAIT_MS = 200;

export const RESEND_CLIENT_PATH = '/oauth/resend/client.json';
export const RESEND_CALLBACK_PATH = '/oauth/resend/callback';

export type DomainStatus = 'not_started' | 'pending' | 'verified' | 'failed' | 'temporary_failure' | 'partially_verified' | 'partially_failed';

export interface MailRecord {
	/** Nom complet, ex. `send.exemple.fr`. */
	name: string;
	type: 'MX' | 'TXT';
	value: string;
	priority?: number;
	status: string;
}

export interface ResendConnection {
	clientId: string;
	redirectUri: string;
	connectedAt: string;
	domain: { id: string; name: string; status: DomainStatus; records: MailRecord[]; dns: 'written' | 'provider' } | null;
	/** Dernière erreur à montrer au propriétaire (domaine refusé, DNS non écrits…). */
	lastError: string | null;
	/** Autorisation retirée chez Resend : il faut reconnecter. */
	revoked: boolean;
}

interface Tokens {
	access: string;
	accessExpiresAt: number;
	refresh: string;
	refreshedAt: number;
}

interface Pending {
	state: string;
	verifier: string;
	siteId: string;
	userId: string;
	origin: string;
	returnTo?: string;
	at: number;
}

export class ResendConnectError extends Error {
	constructor(
		message: string,
		readonly code: 'state' | 'expired' | 'denied' | 'exchange' | 'revoked' | 'api' | 'domain' = 'api'
	) {
		super(message);
	}
}

const UPSERT = `INSERT INTO instance_settings (key, value, updated_at) VALUES (?1, ?2, ?3)
	ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`;

function base64url(bytes: Uint8Array): string {
	return btoa(String.fromCharCode(...bytes))
		.replace(/\+/g, '-')
		.replace(/\//g, '_')
		.replace(/=+$/, '');
}

function randomToken(size: number): string {
	return base64url(crypto.getRandomValues(new Uint8Array(size)));
}

async function challengeOf(verifier: string): Promise<string> {
	return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
}

async function readKey(db: D1Like, key: string): Promise<string | null> {
	const row = await db.prepare('SELECT value FROM instance_settings WHERE key = ?1').bind(key).first<{ value: string }>();
	return row?.value ?? null;
}

async function writeKey(db: D1Like, key: string, value: string): Promise<void> {
	await db.prepare(UPSERT).bind(key, value, new Date().toISOString()).run();
}

/** Lignes modifiées par une écriture ; une forme inconnue est une erreur, pas un « rien écrit ». */
function changesOf(result: unknown): number {
	const outcome = result as { meta?: { changes?: unknown }; changes?: unknown };
	const changes = outcome.meta?.changes ?? outcome.changes;
	if (typeof changes !== 'number' && typeof changes !== 'bigint') throw new Error('Base : nombre de lignes modifiées illisible.');
	return Number(changes);
}

/** Nom d'expéditeur et nom présenté à Resend : celui du site (instance à site unique). */
export async function senderName(db: D1Like): Promise<string> {
	const row = await db.prepare('SELECT name FROM sites ORDER BY created_at LIMIT 1').first<{ name: string }>();
	return row?.name ?? '';
}

/** Document qui présente le site à Resend : son adresse est l'identifiant du client OAuth. */
export function clientDocument(origin: string, siteName: string): Record<string, unknown> {
	return {
		client_id: `${origin}${RESEND_CLIENT_PATH}`,
		client_name: `${siteName} (LightFrame)`.slice(0, 200),
		client_uri: origin,
		redirect_uris: [`${origin}${RESEND_CALLBACK_PATH}`],
		grant_types: ['authorization_code', 'refresh_token'],
		response_types: ['code'],
		token_endpoint_auth_method: 'none',
		scope: SCOPE
	};
}

export async function readConnection(db: D1Like): Promise<ResendConnection | null> {
	const raw = await readKey(db, STATE_KEY);
	return raw ? (JSON.parse(raw) as ResendConnection) : null;
}

async function saveConnection(db: D1Like, connection: ResendConnection): Promise<void> {
	await writeKey(db, STATE_KEY, JSON.stringify(connection));
}

function safeReturnTo(raw: string | undefined): string | undefined {
	if (!raw) return undefined;
	const trimmed = raw.trim();
	if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return undefined;
	return trimmed;
}

/** Prépare l'autorisation et rend l'adresse Resend où envoyer le propriétaire. */
export async function startConnect(
	db: D1Like,
	input: { origin: string; siteId: string; userId: string; returnTo?: string },
	now = Date.now()
): Promise<string> {
	const returnTo = safeReturnTo(input.returnTo);
	const pending: Pending = {
		state: randomToken(24),
		verifier: randomToken(48),
		origin: input.origin,
		siteId: input.siteId,
		userId: input.userId,
		...(returnTo ? { returnTo } : {}),
		at: now
	};
	await writeKey(db, PENDING_KEY, JSON.stringify(pending));
	const url = new URL(`${API}/oauth/authorize`);
	url.search = new URLSearchParams({
		client_id: `${input.origin}${RESEND_CLIENT_PATH}`,
		response_type: 'code',
		redirect_uri: `${input.origin}${RESEND_CALLBACK_PATH}`,
		scope: SCOPE,
		state: pending.state,
		code_challenge: await challengeOf(pending.verifier),
		code_challenge_method: 'S256'
	}).toString();
	return url.toString();
}

async function tokenRequest(params: Record<string, string>): Promise<{ access_token: string; refresh_token: string; expires_in: number }> {
	const res = await fetch(`${API}/oauth/token`, {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams(params).toString()
	});
	const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
	if (!res.ok || typeof body.access_token !== 'string' || typeof body.refresh_token !== 'string') {
		const code = typeof body.error === 'string' ? body.error : `HTTP ${res.status}`;
		// invalid_client : Resend ne reconnaît plus le site (document de connexion introuvable, par exemple
		// après un changement de domaine). Comme un accès retiré, il faut reconnecter le compte.
		throw new ResendConnectError(m.resend_err_token({ code }), code === 'invalid_grant' || code === 'invalid_client' ? 'revoked' : 'exchange');
	}
	return { access_token: body.access_token, refresh_token: body.refresh_token, expires_in: Number(body.expires_in) || 900 };
}

function tokensFrom(response: { access_token: string; refresh_token: string; expires_in: number }, now: number): Tokens {
	return { access: response.access_token, accessExpiresAt: now + response.expires_in * 1000, refresh: response.refresh_token, refreshedAt: now };
}

/** Site de l'autorisation en cours, lu sans la consommer (pour contrôler les droits avant l'échange). */
export async function pendingSite(db: D1Like): Promise<string | null> {
	const raw = await readKey(db, PENDING_KEY);
	return raw ? (JSON.parse(raw) as Pending).siteId : null;
}

/** Chemin de retour demandé lors de `startConnect`, lu sans consommer l'autorisation en cours. */
export async function pendingReturnTo(db: D1Like): Promise<string | null> {
	const raw = await readKey(db, PENDING_KEY);
	if (!raw) return null;
	return safeReturnTo((JSON.parse(raw) as Pending).returnTo) ?? null;
}

/**
 * Retour de Resend : vérifie l'autorisation en cours, échange le code et garde les jetons.
 * Rend le site à rouvrir dans l'administration.
 */
export async function finishConnect(db: D1Like, secret: string, callback: URL, userId: string, now = Date.now()): Promise<string> {
	const raw = await readKey(db, PENDING_KEY);
	await db.prepare('DELETE FROM instance_settings WHERE key = ?1').bind(PENDING_KEY).run();
	if (!raw) throw new ResendConnectError(m.resend_err_no_pending(), 'state');
	const pending = JSON.parse(raw) as Pending;
	if (now - pending.at > PENDING_TTL_MS) throw new ResendConnectError(m.resend_err_expired(), 'expired');
	if (callback.searchParams.get('state') !== pending.state || pending.userId !== userId) {
		throw new ResendConnectError(m.resend_err_state(), 'state');
	}
	// RFC 9207 : Resend signe son retour de son nom d'émetteur (authorization_response_iss_parameter_supported).
	if (callback.searchParams.get('iss') !== ISSUER) throw new ResendConnectError(m.resend_err_state(), 'state');
	if (callback.searchParams.get('error')) throw new ResendConnectError(m.resend_err_denied(), 'denied');
	const code = callback.searchParams.get('code');
	if (!code) throw new ResendConnectError(m.resend_err_state(), 'state');

	const clientId = `${pending.origin}${RESEND_CLIENT_PATH}`;
	const redirectUri = `${pending.origin}${RESEND_CALLBACK_PATH}`;
	const tokens = tokensFrom(
		await tokenRequest({ grant_type: 'authorization_code', client_id: clientId, code, redirect_uri: redirectUri, code_verifier: pending.verifier }),
		now
	);
	await writeKey(db, TOKEN_KEY, await encryptSecret(JSON.stringify(tokens), secret, PURPOSE));
	await saveConnection(db, { clientId, redirectUri, connectedAt: new Date(now).toISOString(), domain: null, lastError: null, revoked: false });
	return pending.siteId;
}

async function markRevoked(db: D1Like): Promise<void> {
	const connection = await readConnection(db);
	if (connection && !connection.revoked) await saveConnection(db, { ...connection, revoked: true });
}

/** Jeton d'accès valable, renouvelé si besoin (ou si `force`). */
export async function accessToken(db: D1Like, secret: string, options: { force?: boolean; now?: number } = {}): Promise<string> {
	const now = options.now ?? Date.now();
	const connection = await readConnection(db);
	if (!connection) throw new ResendConnectError(m.resend_err_not_connected(), 'revoked');
	if (connection.revoked) throw new ResendConnectError(m.resend_revoked(), 'revoked');
	const stored = await readKey(db, TOKEN_KEY);
	if (!stored) throw new ResendConnectError(m.resend_revoked(), 'revoked');
	const tokens = JSON.parse(await decryptSecret(stored, secret, PURPOSE)) as Tokens;
	if (!options.force && tokens.accessExpiresAt - now > 60_000) return tokens.access;

	let fresh: Tokens;
	try {
		fresh = tokensFrom(await tokenRequest({ grant_type: 'refresh_token', client_id: connection.clientId, refresh_token: tokens.refresh }), now);
	} catch (err) {
		// Une autre requête renouvelle peut-être en même temps : son jeton fait foi dès qu'il est écrit.
		for (let attempt = 0; attempt < RACE_CHECKS; attempt += 1) {
			const current = await readKey(db, TOKEN_KEY);
			if (current && current !== stored) return accessToken(db, secret, { now });
			await new Promise((resolve) => setTimeout(resolve, RACE_WAIT_MS));
		}
		if (err instanceof ResendConnectError && err.code === 'revoked') await markRevoked(db);
		throw err;
	}
	const swapped = await db
		.prepare('UPDATE instance_settings SET value = ?1, updated_at = ?2 WHERE key = ?3 AND value = ?4')
		.bind(await encryptSecret(JSON.stringify(fresh), secret, PURPOSE), new Date(now).toISOString(), TOKEN_KEY, stored)
		.run();
	if (changesOf(swapped) !== 1) return accessToken(db, secret, { now });
	return fresh.access;
}

async function resendApi<T>(db: D1Like, secret: string, path: string, init: RequestInit = {}): Promise<T> {
	const headers = new Headers(init.headers);
	headers.set('authorization', `Bearer ${await accessToken(db, secret)}`);
	if (typeof init.body === 'string') headers.set('content-type', 'application/json');
	const res = await fetch(`${API}${path}`, { ...init, headers });
	const text = await res.text();
	if (!res.ok) {
		let detail = `HTTP ${res.status}`;
		try {
			const body = JSON.parse(text) as { message?: string };
			if (body.message) detail = body.message;
		} catch {
			// Réponse non JSON : le code HTTP suffit.
		}
		throw new ResendConnectError(m.resend_err_api({ detail }), 'api');
	}
	return (text ? JSON.parse(text) : {}) as T;
}

interface ApiRecord {
	record: string;
	name: string;
	type: string;
	value: string;
	priority?: number;
	status: string;
}

interface ApiDomain {
	id: string;
	name: string;
	status: DomainStatus;
	records?: ApiRecord[];
}

/** Resend donne des noms relatifs au domaine (`send`, `resend._domainkey`). */
function fullName(name: string, domainName: string): string {
	const clean = name.toLowerCase().replace(/\.$/, '');
	if (clean === '@' || clean === domainName) return domainName;
	return clean.endsWith(`.${domainName}`) ? clean : `${clean}.${domainName}`;
}

/** Enregistrements d'envoi nécessaires (SPF du chemin de retour, DKIM), en noms complets. */
export function mailRecords(domainName: string, records: ApiRecord[]): MailRecord[] {
	return records
		.filter((record) => (record.record === 'DKIM' && record.type === 'TXT') || (record.record === 'SPF' && (record.type === 'MX' || record.type === 'TXT')))
		.map((record) => ({
			name: fullName(record.name, domainName),
			type: record.type as 'MX' | 'TXT',
			value: record.value.replace(/^"(.*)"$/, '$1'),
			...(record.priority !== undefined ? { priority: Number(record.priority) } : {}),
			status: record.status
		}));
}

/** Écrit les enregistrements dans la zone si le site en a la main ; rend false sinon. */
export type MailRecordWriter = (domain: string, records: MailRecord[]) => Promise<boolean>;

async function domainView(db: D1Like, secret: string, id: string, dns: 'written' | 'provider'): Promise<NonNullable<ResendConnection['domain']>> {
	const domain = await resendApi<ApiDomain>(db, secret, `/domains/${encodeURIComponent(id)}`);
	return { id: domain.id, name: domain.name, status: domain.status, records: mailRecords(domain.name, domain.records ?? []), dns };
}

/**
 * Déclare le domaine d'envoi chez Resend (ou reprend celui du compte), écrit les DNS quand c'est
 * possible et lance la vérification.
 */
export async function setupDomain(db: D1Like, secret: string, domainName: string, writeRecords: MailRecordWriter): Promise<ResendConnection> {
	const connection = await readConnection(db);
	if (!connection) throw new ResendConnectError(m.resend_err_not_connected(), 'revoked');
	try {
		const { data: existing } = await resendApi<{ data: ApiDomain[] }>(db, secret, '/domains');
		let id = existing.find((domain) => domain.name === domainName)?.id;
		if (!id) {
			id = (await resendApi<ApiDomain>(db, secret, '/domains', { method: 'POST', body: JSON.stringify({ name: domainName, region: REGION }) })).id;
		}
		const created = await domainView(db, secret, id, 'provider');
		const written = created.status === 'verified' ? false : await writeRecords(domainName, created.records);
		if (created.status !== 'verified') await resendApi(db, secret, `/domains/${encodeURIComponent(id)}/verify`, { method: 'POST' });
		const next: ResendConnection = { ...connection, domain: { ...created, dns: written ? 'written' : 'provider' }, lastError: null };
		await saveConnection(db, next);
		return next;
	} catch (err) {
		const next = { ...connection, lastError: err instanceof Error ? err.message : String(err) };
		await saveConnection(db, next);
		if (err instanceof ResendConnectError && err.code === 'revoked') throw err;
		return next;
	}
}

/** Relit le statut du domaine chez Resend ; relance la vérification tant qu'il n'est pas vérifié. */
export async function refreshDomain(db: D1Like, secret: string): Promise<ResendConnection | null> {
	const connection = await readConnection(db);
	if (!connection?.domain || connection.revoked) return connection;
	const { id, dns } = connection.domain;
	if (connection.domain.status !== 'verified') await resendApi(db, secret, `/domains/${encodeURIComponent(id)}/verify`, { method: 'POST' });
	const next = { ...connection, domain: await domainView(db, secret, id, dns), lastError: null };
	await saveConnection(db, next);
	return next;
}

/** Envoi possible : Resend connecté, autorisation valable et domaine vérifié. */
export function canSend(connection: ResendConnection | null): connection is ResendConnection & { domain: NonNullable<ResendConnection['domain']> } {
	return Boolean(connection && !connection.revoked && connection.domain?.status === 'verified');
}

/** Envoie par le compte Resend du propriétaire, depuis noreply@ du domaine vérifié. */
export async function sendViaResendConnect(db: D1Like, secret: string, mail: OutgoingMail, fromName: string): Promise<void> {
	const connection = await readConnection(db);
	if (!canSend(connection)) throw new ResendConnectError(m.resend_err_not_verified(), 'domain');
	const name = fromName.replace(/[\r\n"<>]/g, '').slice(0, 80);
	const address = `noreply@${connection.domain.name}`;
	const { replyTo, ...rest } = mail;
	const replyHeader = formatReplyToHeader(replyTo);
	await resendApi(db, secret, '/emails', {
		method: 'POST',
		body: JSON.stringify({ from: name ? `${name} <${address}>` : address, ...rest, ...(replyHeader ? { reply_to: replyHeader } : {}) })
	});
}

/** Retire l'accès chez Resend (au mieux) et oublie la connexion. Le domaine reste dans le compte Resend. */
export async function disconnect(db: D1Like, secret: string): Promise<void> {
	const connection = await readConnection(db);
	const stored = await readKey(db, TOKEN_KEY);
	if (connection && stored) {
		try {
			const tokens = JSON.parse(await decryptSecret(stored, secret, PURPOSE)) as Tokens;
			await fetch(`${API}/oauth/revoke`, {
				method: 'POST',
				headers: { 'content-type': 'application/x-www-form-urlencoded' },
				body: new URLSearchParams({ client_id: connection.clientId, token: tokens.refresh, token_type_hint: 'refresh_token' }).toString()
			});
		} catch (err) {
			// Déconnexion locale quand même : l'accès expire seul après 60 jours sans usage.
			console.error('[resend-connect] révocation impossible', err);
		}
	}
	await db.prepare('DELETE FROM instance_settings WHERE key IN (?1, ?2, ?3)').bind(STATE_KEY, TOKEN_KEY, PENDING_KEY).run();
}

/**
 * Contrôle horaire : renouvelle l'autorisation avant ses 60 jours et suit la vérification du domaine.
 * Rend true si l'accès a été retiré chez Resend (à signaler au propriétaire).
 */
export async function keepAlive(db: D1Like, secret: string, now = Date.now()): Promise<boolean> {
	const connection = await readConnection(db);
	if (!connection) return false;
	if (connection.revoked) return true;
	try {
		const stored = await readKey(db, TOKEN_KEY);
		if (!stored) return false;
		const tokens = JSON.parse(await decryptSecret(stored, secret, PURPOSE)) as Tokens;
		if (now - tokens.refreshedAt > KEEP_ALIVE_MS) await accessToken(db, secret, { force: true, now });
		if (connection.domain && connection.domain.status !== 'verified') await refreshDomain(db, secret);
		return false;
	} catch (err) {
		if (err instanceof ResendConnectError && err.code === 'revoked') return true;
		console.error('[resend-connect] contrôle horaire', err);
		return false;
	}
}
