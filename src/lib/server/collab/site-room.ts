/**
 * LIGHTFRAME — Salle d'un site sur Cloudflare : branche `SiteRoomCore` sur le Durable Object des
 * salles (même classe que les pages, nom `site:<id>`), avec des connexions mises en sommeil entre
 * deux messages. Les connexions d'un site portent l'étiquette `site`, ce qui les distingue après
 * un sommeil de celles d'une page.
 *
 * Comme pour les pages, la salle n'est joignable que par le serveur, après contrôle de la
 * session et du rôle (voir `site-rooms.ts`).
 */

import { env } from 'cloudflare:workers';
import { z } from 'zod';
import { getServerD1, getServerDb } from '#lib/db/server.js';
import { PING, PONG } from '#lib/collab/protocol.js';
import { MAX_LABEL, MAX_PATH } from '#lib/collab/site-protocol.js';
import type { BatchD1 } from '#lib/server/mcp/site-grants.js';
import { activeAssistants, recentMessages, saveMessage } from '#lib/server/presence/store.js';
import { getSiteRole } from '#lib/server/site-access.js';
import { ROOM_HEADERS } from './room-headers';
import { acceptedTag } from './socket-expiry';
import { SiteRoomCore, type SiteRoomSocket, type SiteRoomStore, type SiteSocketState } from './site-room-core';

export const SITE_SOCKET_TAG = 'site';

function contentDb(): BatchD1 {
	const db = getServerD1() as BatchD1 | null;
	if (!db) throw new Error('Salle du site : base de contenu absente.');
	return db;
}

const databaseStore: SiteRoomStore = {
	async roleOf(siteId, userId) {
		const site = await getServerDb().getSite(siteId);
		return site ? getSiteRole(site, userId) : null;
	},
	messages: (siteId) => recentMessages(contentDb(), siteId),
	saveMessage: (siteId, message) => saveMessage(contentDb(), siteId, message),
	async assistants(siteId) {
		const auth = env.AUTH_DB;
		return auth ? activeAssistants({ content: contentDb(), auth }, siteId) : [];
	}
};

const stateSchema = z.object({
	siteId: z.string(),
	clientId: z.string(),
	userId: z.string(),
	name: z.string(),
	path: z.string().max(MAX_PATH),
	label: z.string().max(MAX_LABEL),
	idle: z.boolean(),
	sessionExpiresAt: z.number(),
	roleCheckedAt: z.number()
});

function siteSocket(ws: WebSocket): SiteRoomSocket {
	return {
		send: (text) => ws.send(text),
		close: (code, reason) => {
			ws.serializeAttachment(null);
			ws.close(code, reason);
		},
		getState: () => {
			const parsed = stateSchema.safeParse(ws.deserializeAttachment());
			return parsed.success ? parsed.data : null;
		},
		setState: (state: SiteSocketState) => ws.serializeAttachment(state)
	};
}

export interface SiteRoomHandler {
	fetch(request: Request): Promise<Response>;
	webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void>;
	webSocketClose(ws: WebSocket): Promise<void>;
	webSocketError(ws: WebSocket): Promise<void>;
}

export function createSiteRoom(ctx: DurableObjectState): SiteRoomHandler {
	let core: SiteRoomCore | null = null;
	const sockets = new Map<WebSocket, SiteRoomSocket>();
	const socketOf = (ws: WebSocket): SiteRoomSocket => {
		let socket = sockets.get(ws);
		if (!socket) {
			socket = siteSocket(ws);
			sockets.set(ws, socket);
		}
		return socket;
	};
	// Le battement de cœur des onglets ne réveille pas la salle.
	ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));

	const coreFor = (siteId: string): SiteRoomCore => {
		core ??= new SiteRoomCore(siteId, databaseStore, () => ctx.getWebSockets(SITE_SOCKET_TAG).map(socketOf), {
			now: () => Date.now(),
			newId: () => crypto.randomUUID()
		});
		return core;
	};
	/** Après un sommeil, le site de la salle se relit sur la connexion qui la réveille. */
	const coreOf = (ws: WebSocket): SiteRoomCore | null => {
		const state = socketOf(ws).getState();
		return state ? coreFor(state.siteId) : core;
	};

	async function forget(ws: WebSocket, answerClose: boolean): Promise<void> {
		const room = coreOf(ws);
		ws.serializeAttachment(null);
		sockets.delete(ws);
		if (answerClose) ws.close(1000, 'closed');
		await room?.leave();
	}

	return {
		async fetch(request) {
			const url = new URL(request.url);
			const siteId = request.headers.get(ROOM_HEADERS.site);
			if (!siteId) return new Response('Missing site', { status: 400 });
			const room = coreFor(siteId);

			if (url.pathname === '/assistants' && request.method === 'POST') {
				await room.refreshAssistants();
				return Response.json({ ok: true });
			}
			if (url.pathname === '/snapshot' && request.method === 'GET') {
				return Response.json({ people: room.snapshotPeople() });
			}
			if (url.pathname !== '/ws') return new Response('Not found', { status: 404 });
			if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return new Response('Expected WebSocket', { status: 426 });

			const header = (name: string) => request.headers.get(name) ?? '';
			const who = {
				clientId: header(ROOM_HEADERS.client),
				userId: header(ROOM_HEADERS.user),
				name: decodeURIComponent(header(ROOM_HEADERS.name)),
				sessionExpiresAt: Number(header(ROOM_HEADERS.sessionExpiresAt)),
				path: '/',
				label: '',
				idle: false
			};
			if (!who.clientId || !who.userId || !Number.isFinite(who.sessionExpiresAt)) return new Response('Bad room request', { status: 400 });
			if (room.isFull()) return new Response('Room is full', { status: 503 });

			const pair = new WebSocketPair();
			ctx.acceptWebSocket(pair[1], [SITE_SOCKET_TAG, acceptedTag(Date.now())]);
			await room.join(socketOf(pair[1]), who);
			return new Response(null, { status: 101, webSocket: pair[0] });
		},

		async webSocketMessage(ws, message) {
			if (typeof message !== 'string') return;
			const room = coreOf(ws);
			if (room) await room.receive(socketOf(ws), message);
		},

		async webSocketClose(ws) {
			await forget(ws, true);
		},

		async webSocketError(ws) {
			await forget(ws, false);
		}
	};
}
