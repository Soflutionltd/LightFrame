/**
 * LIGHTFRAME — Accès du serveur aux salles de pages.
 *
 * Trois usages :
 *  - ouvrir la connexion temps réel d'un éditeur (`openPageRoom`), après contrôle de
 *    l'origine, de la session, de la double authentification et du rôle sur le site ;
 *  - ouvrir celle d'un aperçu du site, en lecture seule, pour qui a déjà le droit de voir
 *    les brouillons (membre en aperçu ou lien d'aperçu valide) ;
 *  - faire passer par la salle les écritures du brouillon venues d'ailleurs (API, MCP,
 *    restauration, publication), pour qu'elles apparaissent dans les éditeurs ouverts.
 *
 * Sans liaison `PAGE_ROOMS` (développement, instance auto-hébergée non mise à jour),
 * l'éditeur garde l'enregistrement classique avec contrôle de révision.
 */

import type { RequestEvent } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { m } from '#lib/paraglide/messages.js';
import { requiresTwoFactor } from '#lib/server/security/audit.js';
import { isSiteInstance } from '#lib/server/site-loader.js';
import { isSiteMember, requirePageAccess } from '#lib/server/site-access.js';
import { getServerDb } from '#lib/db/server.js';
import { previewAccessUntil } from '#lib/server/preview.js';
import type { EditOp } from '#lib/collab/ops.js';
import type { UpdatePagePayload } from '#lib/types/page.js';
import type { RoomGuest } from './room-core.js';
import { ROOM_HEADERS } from './room-headers';

const ROOM_PATH = /^\/api\/pages\/([^/]+)\/(room|watch)$/;
const CLIENT_ID = /^[A-Za-z0-9-]{8,64}$/;

export function isPageRoomPath(pathname: string): boolean {
	return ROOM_PATH.test(pathname);
}

/**
 * Liaison des salles, ou `null` : absente, ou coupée par `PAGE_ROOMS_DISABLED = "1"`.
 * Une version qui a introduit un Durable Object ne se remet pas en arrière chez Cloudflare :
 * cette variable est le moyen de revenir à l'enregistrement classique sans redéployer l'ancien code.
 */
function rooms(): DurableObjectNamespace | null {
	return env.PAGE_ROOMS && env.PAGE_ROOMS_DISABLED !== '1' ? env.PAGE_ROOMS : null;
}

/** Les salles existent-elles sur cette instance ? */
export function hasPageRooms(): boolean {
	return rooms() !== null;
}

function roomStub(pageId: string): DurableObjectStub | null {
	const namespace = rooms();
	return namespace ? namespace.get(namespace.idFromName(pageId)) : null;
}

export class RoomRevisionConflict extends Error {}

async function call(pageId: string, path: string, body: unknown): Promise<boolean> {
	const stub = roomStub(pageId);
	if (!stub) return false;
	const response = await stub.fetch(`https://page-room${path}`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', [ROOM_HEADERS.page]: pageId },
		body: JSON.stringify(body)
	});
	if (response.status === 409) throw new RoomRevisionConflict();
	if (!response.ok) throw new Error(`Salle de la page : réponse ${response.status} sur ${path}`);
	return true;
}

/**
 * Écrit le brouillon par la salle. `false` : pas de salle sur cette instance, à l'appelant
 * d'écrire en base lui-même.
 * @throws RoomRevisionConflict si `expectedRevision` est périmée.
 */
export function applyThroughRoom(
	pageId: string,
	payload: UpdatePagePayload,
	editorId: string | null,
	expectedRevision?: number
): Promise<boolean> {
	return call(pageId, '/apply', { payload, editorId, expectedRevision });
}

export class RoomEditsRefused extends Error {
	constructor(readonly reason: 'invalid' | 'too_large') {
		super(reason === 'too_large' ? 'Contenu de la page trop volumineux.' : 'Opérations refusées par la salle.');
	}
}

/**
 * Applique des opérations de blocs par la salle (assistant IA) : les éditeurs ouverts les voient
 * arriver une à une. `null` : pas de salle sur cette instance, à l'appelant d'écrire en base.
 * @throws RoomEditsRefused si la salle refuse le lot.
 */
export async function editThroughRoom(
	pageId: string,
	edits: EditOp[],
	editorId: string | null,
	guest: RoomGuest | null
): Promise<{ applied: number; revision: number; saved: boolean } | null> {
	const stub = roomStub(pageId);
	if (!stub) return null;
	const response = await stub.fetch('https://page-room/edits', {
		method: 'POST',
		headers: { 'content-type': 'application/json', [ROOM_HEADERS.page]: pageId },
		body: JSON.stringify({ edits, editorId, guest })
	});
	if (response.status === 400) throw new RoomEditsRefused('invalid');
	if (response.status === 413) throw new RoomEditsRefused('too_large');
	if (!response.ok) throw new Error(`Salle de la page : réponse ${response.status} sur /edits`);
	return (await response.json()) as { applied: number; revision: number; saved: boolean };
}

/** Fait enregistrer en base tout ce que la salle n'a pas encore écrit. */
export function flushRoom(pageId: string): Promise<boolean> {
	return call(pageId, '/flush', {});
}

/** Le brouillon a été remplacé en base : les éditeurs ouverts reçoivent le nouveau contenu. */
export function reloadRoom(pageId: string): Promise<boolean> {
	return call(pageId, '/reload', {});
}

/** Prévient les éditeurs ouverts que les commentaires de la page ont changé. */
export function announceComments(pageId: string): Promise<boolean> {
	return call(pageId, '/comments', {});
}

export function announcePublished(pageId: string, userId: string, by: string): Promise<boolean> {
	return call(pageId, '/published', { userId, by });
}

type SessionUser = { id: string; name?: string | null; email?: string | null; twoFactorEnabled?: boolean | null };

/**
 * Répond à la demande de connexion temps réel d'un éditeur (chemin vérifié par
 * `isPageRoomPath`). À appeler une fois la session posée sur `locals`.
 */
export async function openPageRoom(event: RequestEvent): Promise<Response> {
	const match = ROOM_PATH.exec(event.url.pathname);
	if (!match) throw new Error(`Chemin de salle inattendu : ${event.url.pathname}`);
	if (event.request.method !== 'GET' || event.request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
		return json({ message: m.collab_err_websocket() }, { status: 426 });
	}
	// Un autre site ne doit pas pouvoir ouvrir la salle avec les cookies du visiteur.
	if (event.request.headers.get('origin') !== event.url.origin) {
		return json({ message: m.collab_err_origin() }, { status: 403 });
	}
	const stub = roomStub(match[1]);
	if (!stub) return json({ message: m.collab_err_unavailable() }, { status: 404 });
	if (match[2] === 'watch') return watchPageRoom(event, stub, match[1]);

	const user = (event.locals as { user?: SessionUser }).user;
	const session = (event.locals as { session?: { expiresAt?: string | Date } }).session;
	if (user && user.twoFactorEnabled !== true && requiresTwoFactor(event.url.pathname, isSiteInstance())) {
		return json({ message: m.auth_err_twofa_required() }, { status: 403 });
	}
	const clientId = event.url.searchParams.get('client') ?? '';
	if (!CLIENT_ID.test(clientId)) return json({ message: m.collab_err_websocket() }, { status: 400 });

	// Lève 401, 403 ou 404 comme toute autre route de la page.
	const { userId } = await requirePageAccess(event, match[1], 'author');
	const expiresAt = session?.expiresAt ? new Date(session.expiresAt).getTime() : Number.NaN;
	if (!Number.isFinite(expiresAt)) return json({ message: m.collab_err_unavailable() }, { status: 401 });

	const headers = new Headers(event.request.headers);
	headers.set(ROOM_HEADERS.page, match[1]);
	headers.set(ROOM_HEADERS.client, clientId);
	headers.set(ROOM_HEADERS.user, userId);
	headers.set(ROOM_HEADERS.name, encodeURIComponent((user?.name?.trim() || user?.email || userId).slice(0, 80)));
	headers.set(ROOM_HEADERS.sessionExpiresAt, String(expiresAt));
	headers.delete(ROOM_HEADERS.viewer);
	return stub.fetch('https://page-room/ws', { headers });
}

/**
 * Connexion d'un aperçu du site : il reçoit les modifications de la page au fil de l'eau et
 * n'écrit rien. Le droit est celui de voir les brouillons du site, borné à la durée du lien.
 */
async function watchPageRoom(event: RequestEvent, stub: DurableObjectStub, pageId: string): Promise<Response> {
	const db = getServerDb();
	const page = await db.getPage(pageId);
	const until = page
		? await previewAccessUntil(event.cookies, event.locals, page.site_id, async () => {
				const site = await db.getSite(page.site_id);
				return site !== null && (await isSiteMember(event.locals, site));
			})
		: null;
	// Même réponse pour une page inconnue et un aperçu refusé : on n'apprend pas qu'une page existe.
	if (until === null) return json({ message: m.collab_err_unavailable() }, { status: 404 });

	const headers = new Headers(event.request.headers);
	headers.set(ROOM_HEADERS.page, pageId);
	headers.set(ROOM_HEADERS.client, `watch-${crypto.randomUUID()}`);
	headers.set(ROOM_HEADERS.user, 'viewer');
	headers.set(ROOM_HEADERS.name, 'viewer');
	headers.set(ROOM_HEADERS.sessionExpiresAt, String(until));
	headers.set(ROOM_HEADERS.viewer, '1');
	return stub.fetch('https://page-room/ws', { headers });
}
