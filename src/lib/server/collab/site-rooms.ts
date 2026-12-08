/**
 * LIGHTFRAME — Accès du serveur à la salle d'un site (présence dans l'administration).
 *
 *  - ouvrir la connexion temps réel d'un onglet de l'administration (`openSiteRoom`), après
 *    contrôle de l'origine, de la session, de la double authentification et du rôle ;
 *  - prévenir la salle qu'un assistant IA vient d'agir : `announceAssistants`, dans room-namespace.ts.
 *
 * La salle est une instance du Durable Object des pages, nommée `site:<id>`. Sans lui
 * (développement, instance sans Durable Object), la présence passe par l'API de repli.
 */

import type { RequestEvent } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages.js';
import { requiresTwoFactor } from '#lib/server/security/audit.js';
import { isSiteInstance } from '#lib/server/site-loader.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import type { PresencePerson } from '#lib/collab/site-protocol.js';
import { getServerD1 } from '#lib/db/server.js';
import { listActivePresence } from '#lib/server/presence/store.js';
import { ROOM_HEADERS, SITE_ROOM_HOST, stripRoomHeaders } from './room-headers';
import { siteRoomStub } from './room-namespace';

const SITE_ROOM_PATH = /^\/api\/sites\/([^/]+)\/presence\/live$/;
const CLIENT_ID = /^[A-Za-z0-9-]{8,64}$/;

export function isSiteRoomPath(pathname: string): boolean {
	return SITE_ROOM_PATH.test(pathname);
}

/** Personnes actuellement connectées sur le site (salle temps réel, ou table de repli). */
export async function listSitePeople(siteId: string): Promise<PresencePerson[]> {
	const stub = siteRoomStub(siteId);
	if (stub) {
		try {
			const response = await stub.fetch(`https://${SITE_ROOM_HOST}/snapshot`, {
				method: 'GET',
				headers: { [ROOM_HEADERS.site]: siteId }
			});
			if (response.ok) {
				const body = (await response.json()) as { people?: PresencePerson[] };
				if (Array.isArray(body.people)) return body.people;
			}
		} catch {
			// Une indisponibilité passagère de la salle ne bloque pas les outils MCP.
		}
	}
	const db = getServerD1();
	if (!db) return [];
	try {
		return await listActivePresence(db, siteId);
	} catch {
		return [];
	}
}

type SessionUser = { id: string; name?: string | null; email?: string | null; twoFactorEnabled?: boolean | null };

/** Répond à la demande de connexion temps réel d'un onglet (chemin vérifié par `isSiteRoomPath`). */
export async function openSiteRoom(event: RequestEvent): Promise<Response> {
	const match = SITE_ROOM_PATH.exec(event.url.pathname);
	if (!match) throw new Error(`Chemin de salle inattendu : ${event.url.pathname}`);
	if (event.request.method !== 'GET' || event.request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
		return json({ message: m.collab_err_websocket() }, { status: 426 });
	}
	// Un autre site ne doit pas pouvoir ouvrir la salle avec les cookies du visiteur.
	if (event.request.headers.get('origin') !== event.url.origin) return json({ message: m.collab_err_origin() }, { status: 403 });
	const stub = siteRoomStub(match[1]);
	if (!stub) return json({ message: m.collab_err_unavailable() }, { status: 404 });

	const user = (event.locals as { user?: SessionUser }).user;
	const session = (event.locals as { session?: { expiresAt?: string | Date } }).session;
	if (user && user.twoFactorEnabled !== true && requiresTwoFactor(event.url.pathname, isSiteInstance())) {
		return json({ message: m.auth_err_twofa_required() }, { status: 403 });
	}
	const clientId = event.url.searchParams.get('client') ?? '';
	if (!CLIENT_ID.test(clientId)) return json({ message: m.collab_err_websocket() }, { status: 400 });

	// Lève 401, 403 ou 404 comme toute autre route du site.
	const { userId, site } = await requireSiteAccess(event, match[1], 'author');
	const expiresAt = session?.expiresAt ? new Date(session.expiresAt).getTime() : Number.NaN;
	if (!Number.isFinite(expiresAt)) return json({ message: m.collab_err_unavailable() }, { status: 401 });

	const headers = stripRoomHeaders(new Headers(event.request.headers));
	headers.set(ROOM_HEADERS.site, site.id);
	headers.set(ROOM_HEADERS.client, clientId);
	headers.set(ROOM_HEADERS.user, userId);
	headers.set(ROOM_HEADERS.name, encodeURIComponent((user?.name?.trim() || user?.email || userId).slice(0, 80)));
	headers.set(ROOM_HEADERS.sessionExpiresAt, String(expiresAt));
	return stub.fetch(`https://${SITE_ROOM_HOST}/ws`, { headers });
}
