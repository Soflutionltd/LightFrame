/**
 * LIGHTFRAME — Durable Object d'une page : une salle par page ouverte.
 *
 * Branche `RoomCore` sur Cloudflare : connexions WebSocket mises en sommeil entre deux
 * messages, base D1 du site, minuteries. La classe exportée par le Worker (`_worker.js`,
 * écrite par scripts/postbuild.mjs) délègue ici.
 *
 * La salle n'est jamais joignable depuis Internet : seules les routes du serveur
 * l'appellent, après avoir vérifié la session et le rôle (voir `rooms.ts`).
 */

import { z } from 'zod';
import { getServerDb } from '#lib/db/server.js';
import { PING, PONG } from '#lib/collab/protocol.js';
import type { RoomDoc } from '#lib/collab/ops.js';
import type { Page, UpdatePagePayload } from '#lib/types/page.js';
import { getSiteRole } from '#lib/server/site-access.js';
import { ROOM_HEADERS } from './room-headers';
import {
	RoomConflict,
	RoomCore,
	RoomPageGone,
	type RoomSocket,
	type RoomStore,
	type SocketState,
	RoomTooLarge,
	parseServerEdits
} from './room-core';

export function docOf(page: Page): RoomDoc {
	return {
		blocks: page.content?.blocks ?? [],
		title: page.title,
		slug: page.slug,
		seo: page.seo ?? {},
		is_homepage: page.is_homepage
	};
}

const databaseStore: RoomStore = {
	async load(pageId) {
		const page = await getServerDb().getPage(pageId);
		return page ? { doc: docOf(page), revision: page.revision ?? 0 } : null;
	},
	async save(pageId, fields, editorIds) {
		const db = getServerDb();
		if (!(await db.getPage(pageId))) throw new RoomPageGone();
		return db.updatePage(pageId, fields, { coEditorIds: editorIds });
	},
	async saveRecovery(pageId, content, userId) {
		await getServerDb().savePageVersion(pageId, { createdBy: userId, kind: 'recovery', content });
	},
	async roleOf(pageId, userId) {
		const db = getServerDb();
		const page = await db.getPage(pageId);
		const site = page ? await db.getSite(page.site_id) : null;
		return site ? getSiteRole(site, userId) : null;
	}
};

const stateSchema = z.object({
	pageId: z.string(),
	clientId: z.string(),
	userId: z.string(),
	name: z.string(),
	block: z.string().nullable(),
	sessionExpiresAt: z.number(),
	roleCheckedAt: z.number(),
	viewer: z.boolean().optional()
});

function roomSocket(ws: WebSocket): RoomSocket {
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
		setState: (state: SocketState) => ws.serializeAttachment(state)
	};
}

const applySchema = z.object({
	payload: z.record(z.string(), z.unknown()),
	editorId: z.string().nullable(),
	expectedRevision: z.number().int().min(0).optional()
});

const editsSchema = z.object({
	edits: z.array(z.unknown()),
	editorId: z.string().nullable(),
	guest: z.object({ clientId: z.string().min(1).max(500), name: z.string().min(1).max(120), block: z.string().max(200).nullable() }).nullish()
});

/** Ce que le Durable Object exporté par le Worker attend de son implémentation. */
export interface PageRoomHandler {
	fetch(request: Request): Promise<Response>;
	webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void>;
	webSocketClose(ws: WebSocket): Promise<void>;
	webSocketError(ws: WebSocket): Promise<void>;
}

export function createPageRoom(ctx: DurableObjectState): PageRoomHandler {
	let core: RoomCore | null = null;
	const sockets = new Map<WebSocket, RoomSocket>();
	const socketOf = (ws: WebSocket): RoomSocket => {
		let socket = sockets.get(ws);
		if (!socket) {
			socket = roomSocket(ws);
			sockets.set(ws, socket);
		}
		return socket;
	};

	// Le battement de cœur des éditeurs ne réveille pas la salle.
	ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));

	const coreFor = (pageId: string): RoomCore => {
		core ??= new RoomCore(
			pageId,
			databaseStore,
			() => ctx.getWebSockets().map(socketOf),
			{
				now: () => Date.now(),
				setTimer: (run, delayMs) => setTimeout(run, delayMs),
				clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>)
			}
		);
		return core;
	};

	/** Après un sommeil, la page de la salle se relit sur la connexion qui la réveille. */
	const coreOf = (ws: WebSocket): RoomCore | null => {
		const state = socketOf(ws).getState();
		return state ? coreFor(state.pageId) : core;
	};

	async function connect(request: Request, room: RoomCore): Promise<Response> {
		const header = (name: string) => request.headers.get(name) ?? '';
		const who = {
			clientId: header(ROOM_HEADERS.client),
			userId: header(ROOM_HEADERS.user),
			name: decodeURIComponent(header(ROOM_HEADERS.name)),
			sessionExpiresAt: Number(header(ROOM_HEADERS.sessionExpiresAt)),
			...(header(ROOM_HEADERS.viewer) === '1' ? { viewer: true } : {})
		};
		if (!who.clientId || !who.userId || !Number.isFinite(who.sessionExpiresAt)) {
			return new Response('Bad room request', { status: 400 });
		}
		if ('viewer' in who ? room.viewersFull() : room.isFull()) return new Response('Room is full', { status: 503 });

		const pair = new WebSocketPair();
		ctx.acceptWebSocket(pair[1]);
		await room.join(socketOf(pair[1]), who);
		return new Response(null, { status: 101, webSocket: pair[0] });
	}

	async function forget(ws: WebSocket, answerClose: boolean): Promise<void> {
		const room = coreOf(ws);
		ws.serializeAttachment(null);
		sockets.delete(ws);
		// À cette date de compatibilité, la fermeture demandée par le navigateur attend la réponse de la salle.
		if (answerClose) ws.close(1000, 'closed');
		await room?.leave();
	}

	return {
		async fetch(request) {
			const url = new URL(request.url);
			const pageId = request.headers.get(ROOM_HEADERS.page);
			if (!pageId) return new Response('Missing page', { status: 400 });
			const room = coreFor(pageId);

			try {
				if (url.pathname === '/ws') {
					if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
						return new Response('Expected WebSocket', { status: 426 });
					}
					return await connect(request, room);
				}
				if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
				if (url.pathname === '/apply') {
					const body = applySchema.parse(await request.json());
					await room.applyPayload(body.payload as UpdatePagePayload, body.editorId, body.expectedRevision);
					return Response.json({ ok: true });
				}
				if (url.pathname === '/edits') {
					const body = editsSchema.parse(await request.json());
					const edits = parseServerEdits(body.edits);
					if (!edits) return Response.json({ code: 'INVALID_EDITS' }, { status: 400 });
					return Response.json(await room.applyEdits(edits, body.editorId, body.guest ?? undefined));
				}
				if (url.pathname === '/flush') {
					await room.flush();
					return Response.json({ ok: true });
				}
				if (url.pathname === '/reload') {
					await room.reload();
					return Response.json({ ok: true });
				}
				if (url.pathname === '/comments') {
					await room.announceComments();
					return Response.json({ ok: true });
				}
				if (url.pathname === '/published') {
					const body = z.object({ userId: z.string(), by: z.string() }).parse(await request.json());
					await room.announcePublished(body.userId, body.by);
					return Response.json({ ok: true });
				}
				return new Response('Not found', { status: 404 });
			} catch (err) {
				if (err instanceof RoomConflict) return Response.json({ code: 'REVISION_CONFLICT' }, { status: 409 });
				if (err instanceof RoomPageGone) return Response.json({ code: 'PAGE_GONE' }, { status: 404 });
				if (err instanceof RoomTooLarge) return Response.json({ code: 'TOO_LARGE' }, { status: 413 });
				throw err;
			}
		},

		async webSocketMessage(ws, message) {
			if (typeof message !== 'string') return;
			await coreOf(ws)?.receive(socketOf(ws), message);
		},

		async webSocketClose(ws) {
			await forget(ws, true);
		},

		async webSocketError(ws) {
			await forget(ws, false);
		}
	};
}

declare global {
	/** Fabrique lue par le Durable Object exporté dans `_worker.js` (scripts/postbuild.mjs). */
	var __lightframePageRoom: ((ctx: DurableObjectState) => PageRoomHandler) | undefined;
}

/** Appelé au chargement du serveur : rend la salle disponible pour le Durable Object. */
export function registerPageRoom(): void {
	globalThis.__lightframePageRoom = createPageRoom;
}
