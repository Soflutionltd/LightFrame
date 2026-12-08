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
import { ROOM_HEADERS, SITE_ROOM_HOST } from './room-headers';
import { SITE_SOCKET_TAG, createSiteRoom, type SiteRoomHandler } from './site-room';
import { CLOSE_SILENT, SOCKET_SILENT_MS, SocketExpiry, acceptedAt, acceptedTag } from './socket-expiry';
import {
	RoomBlockLocked,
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
	viewer: z.boolean().optional(),
	holds: z.string().nullable().optional()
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
	expectedRevision: z.number().int().min(0).optional(),
	/** Assistant qui réécrit la page : il ne passe pas sur un bloc dont quelqu'un a la main. */
	assistant: z.string().min(1).max(500).optional()
});

const editsSchema = z.object({
	edits: z.array(z.unknown()),
	editorId: z.string().nullable(),
	expectedRevision: z.number().int().min(0).optional(),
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
		ctx.acceptWebSocket(pair[1], [acceptedTag(Date.now())]);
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
					await room.applyPayload(body.payload as UpdatePagePayload, body.editorId, body.expectedRevision, body.assistant);
					return Response.json({ ok: true });
				}
				if (url.pathname === '/edits') {
					const body = editsSchema.parse(await request.json());
					const edits = parseServerEdits(body.edits);
					if (!edits) return Response.json({ code: 'INVALID_EDITS' }, { status: 400 });
					return Response.json(await room.applyEdits(edits, body.editorId, body.guest ?? undefined, body.expectedRevision));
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
				if (err instanceof RoomBlockLocked) return Response.json({ code: 'BLOCK_LOCKED', block: err.block, by: err.by }, { status: 423 });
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

/** Le Durable Object entier : une salle, plus l'alarme qui ferme les connexions muettes. */
export interface RoomHandler extends PageRoomHandler {
	alarm(): Promise<void>;
}

declare global {
	/** Fabrique lue par le Durable Object exporté dans `_worker.js` (scripts/postbuild.mjs). */
	var __lightframePageRoom: ((ctx: DurableObjectState) => RoomHandler) | undefined;
}

/**
 * Une instance du Durable Object sert une page ou un site (`site:<id>`, voir `site-room.ts`) :
 * la requête le dit par son adresse interne, une connexion par son étiquette, qui survit au sommeil.
 */
function createRoom(ctx: DurableObjectState): RoomHandler {
	let page: PageRoomHandler | null = null;
	let site: SiteRoomHandler | null = null;
	const pageRoom = () => (page ??= createPageRoom(ctx));
	const siteRoom = () => (site ??= createSiteRoom(ctx));
	const roomOf = (ws: WebSocket) => (ctx.getTags(ws).includes(SITE_SOCKET_TAG) ? siteRoom() : pageRoom());

	const expiry = new SocketExpiry<WebSocket>();
	/** Connexions déjà fermées et oubliées pour silence : leur fin éventuelle ne repasse pas par la salle. */
	const closedForSilence = new WeakSet<WebSocket>();
	/** Vrai quand une alarme est sûrement programmée : évite de la relire à chaque connexion. */
	let alarmPlanned = false;
	async function planAlarm(): Promise<void> {
		if (alarmPlanned) return;
		alarmPlanned = true;
		if ((await ctx.storage.getAlarm()) === null) await ctx.storage.setAlarm(Date.now() + SOCKET_SILENT_MS);
	}

	return {
		async fetch(request) {
			const response = await (new URL(request.url).hostname === SITE_ROOM_HOST ? siteRoom() : pageRoom()).fetch(request);
			// Une connexion neuve a un délai complet : la vérification suivante la découvre à son heure.
			if (response.webSocket) await planAlarm();
			return response;
		},
		async webSocketMessage(ws, message) {
			expiry.touch(ws, Date.now());
			await roomOf(ws).webSocketMessage(ws, message);
		},
		async webSocketClose(ws) {
			expiry.forget(ws);
			if (!closedForSilence.has(ws)) await roomOf(ws).webSocketClose(ws);
		},
		async webSocketError(ws) {
			expiry.forget(ws);
			if (!closedForSilence.has(ws)) await roomOf(ws).webSocketError(ws);
		},
		async alarm() {
			const now = Date.now();
			// Une connexion déjà en train de se fermer ne compte plus.
			const open = ctx.getWebSockets().filter((ws) => ws.readyState === WebSocket.OPEN);
			const { expired, nextAt } = expiry.sweep(open, now, (ws) => {
				const pinged = ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? null;
				const arrived = acceptedAt(ctx.getTags(ws));
				return pinged === null ? arrived : Math.max(pinged, arrived ?? 0);
			});
			// La suite est programmée avant de fermer : un départ en échec ne suspend pas la surveillance,
			// et une connexion arrivée pendant ces départs trouve `alarmPlanned` juste.
			alarmPlanned = nextAt !== null;
			if (nextAt !== null) await ctx.storage.setAlarm(nextAt);
			const failures: unknown[] = [];
			for (const ws of expired) {
				closedForSilence.add(ws);
				try {
					ws.close(CLOSE_SILENT, 'silent');
				} catch {
					// Déjà fermée de l'autre côté : il ne reste qu'à l'oublier.
				}
				// Un client parti ne répondra pas à la fermeture : la salle l'oublie sans attendre.
				try {
					await roomOf(ws).webSocketError(ws);
				} catch (err) {
					failures.push(err);
				}
			}
			// Chaque connexion a été traitée ; un départ en échec reste une erreur de l'alarme.
			if (failures.length > 0) throw new AggregateError(failures, 'Salle : départ de connexions muettes en échec');
		}
	};
}

/** Appelé au chargement du serveur : rend la salle disponible pour le Durable Object. */
export function registerPageRoom(): void {
	globalThis.__lightframePageRoom = createRoom;
}
