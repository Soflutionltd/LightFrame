/**
 * LIGHTFRAME — Salle d'une page ouverte à plusieurs.
 *
 * La salle est seule à ordonner les modifications du brouillon : elle applique chaque
 * opération reçue, la rediffuse à tous les éditeurs ouverts, puis enregistre le brouillon
 * en base par à-coups (mêmes écritures, mêmes versions et mêmes auteurs qu'un enregistrement
 * ordinaire). L'API, le MCP et les restaurations passent par elle, pour apparaître aussi
 * dans les éditeurs ouverts.
 *
 * Ce fichier ne connaît ni Cloudflare ni la base : le Durable Object lui fournit les
 * connexions, le stockage et les minuteries (voir `page-room.ts`).
 */

import { z } from 'zod';
import { applyEdit, blockLineage, diffDocs, BLOCK_FIELDS, PAGE_FIELDS, type EditOp, type RoomDoc } from '#lib/collab/ops.js';
import { isSoundSubtree, normalizeBlocks, isSoundTree } from '#lib/collab/block-tree.js';
import {
	CLOSE_FLOODED,
	CLOSE_FORBIDDEN,
	CLOSE_GONE,
	CLOSE_UNAUTHORIZED,
	SERVER_CLIENT,
	peerColor,
	type ClientMessage,
	type Peer,
	type ServerMessage
} from '#lib/collab/protocol.js';
import type { Page, PageContent, UpdatePagePayload } from '#lib/types/page.js';
import { roleAtLeast, type SiteRole } from '#lib/utils/site-roles.js';

/** Enregistrement en base : après ce silence, et au plus tard après ce délai d'édition continue. */
export const FLUSH_IDLE_MS = 2_000;
export const FLUSH_MAX_MS = 10_000;
const FLUSH_RETRY_MS = 5_000;
/** Le rôle de chaque personne est relu en base au plus toutes les minutes. */
const ROLE_CHECK_MS = 60_000;
/** Au plus une version de récupération par page sur cette durée. */
const RECOVERY_EVERY_MS = 30_000;
export const MAX_PEERS = 32;
/** Aperçus ouverts sur une même page, comptés à part des éditeurs. */
export const MAX_VIEWERS = 32;
/** Un assistant IA reste affiché parmi les présents ce temps-là après sa dernière écriture. */
export const GUEST_MS = 12_000;
/** Opérations d'un seul appel venu du serveur (assistant IA). */
export const MAX_SERVER_EDITS = 200;
/** Une ligne D1 plafonne à 2 Mo : le contenu d'une page reste en dessous. */
export const MAX_CONTENT_CHARS = 1_800_000;
export const MAX_MESSAGE_CHARS = 1_000_000;
/**
 * Débit par compte et par page. Un éditeur envoie au plus 8 messages par seconde ; la réserve
 * couvre le renvoi d'un long travail hors ligne. Au-delà, la connexion est fermée.
 */
export const RATE_MESSAGES_PER_S = 30;
export const RATE_MESSAGES_BURST = 3_000;
export const RATE_CHARS_PER_S = 400_000;
export const RATE_CHARS_BURST = 8_000_000;

/** Ce que la salle garde sur chaque connexion (survit à sa mise en sommeil). */
export interface SocketState {
	pageId: string;
	clientId: string;
	userId: string;
	name: string;
	block: string | null;
	/** Fin de la session du compte, en millisecondes. */
	sessionExpiresAt: number;
	roleCheckedAt: number;
	/** Aperçu du site : reçoit les modifications, n'écrit rien, n'apparaît pas parmi les présents. */
	viewer?: boolean;
}

export interface RoomSocket {
	send(text: string): void;
	close(code: number, reason: string): void;
	getState(): SocketState | null;
	setState(state: SocketState): void;
}

export interface LoadedPage {
	doc: RoomDoc;
	revision: number;
}

export interface RoomStore {
	load(pageId: string): Promise<LoadedPage | null>;
	save(pageId: string, fields: UpdatePagePayload, editorIds: string[]): Promise<Page>;
	/** Garde dans l'historique un contenu sur le point d'être perdu pour `userId`. */
	saveRecovery(pageId: string, content: PageContent, userId: string): Promise<void>;
	roleOf(pageId: string, userId: string): Promise<SiteRole | null>;
}

export interface RoomClock {
	now(): number;
	setTimer(run: () => void, delayMs: number): unknown;
	clearTimer(handle: unknown): void;
}

export class RoomConflict extends Error {
	constructor(readonly revision: number) {
		super('Le brouillon a été modifié depuis votre dernière lecture.');
	}
}

export class RoomTooLarge extends Error {
	constructor() {
		super('Contenu de la page trop volumineux.');
	}
}

export class RoomPageGone extends Error {
	constructor() {
		super('Page introuvable.');
	}
}

type DirtyField = 'content' | (typeof PAGE_FIELDS)[number];

const blockId = z.string().min(1).max(200);
const parentId = blockId.nullable();
const index = z.number().int().min(0).max(100_000);

const editSchema = z.discriminatedUnion('t', [
	z.object({
		t: z.literal('set'),
		id: blockId,
		field: z.enum(BLOCK_FIELDS),
		key: z.string().min(1).max(200).optional(),
		value: z.unknown().optional()
	}),
	// Le bloc inséré est contrôlé à part (`isSoundSubtree`) : profondeur bornée, identifiants uniques.
	z.object({ t: z.literal('insert'), parent: parentId, index, block: z.record(z.string(), z.unknown()) }),
	z.object({ t: z.literal('remove'), id: blockId }),
	z.object({ t: z.literal('move'), id: blockId, parent: parentId, index }),
	z.object({ t: z.literal('order'), parent: parentId, ids: z.array(blockId).max(10_000) }),
	z.object({ t: z.literal('page'), field: z.enum(PAGE_FIELDS), value: z.unknown() })
]);

const clientMessageSchema = z.discriminatedUnion('type', [
	z.object({ type: z.literal('edits'), seq: z.number().int().min(0), edits: z.array(editSchema).min(1).max(2_000) }),
	z.object({ type: z.literal('presence'), block: blockId.nullable() })
]);

/** Valeur attendue pour chaque champ de page : une opération mal formée ne doit pas corrompre la page. */
const pageFieldSchemas = {
	title: z.string().max(500),
	slug: z.string().max(500),
	seo: z.record(z.string(), z.unknown()),
	is_homepage: z.boolean()
} satisfies Record<(typeof PAGE_FIELDS)[number], z.ZodType>;

function validEdit(edit: EditOp): boolean {
	if (edit.t === 'page') return pageFieldSchemas[edit.field].safeParse(edit.value).success;
	if (edit.t === 'insert') return isSoundSubtree(edit.block);
	if (edit.t !== 'set') return true;
	if (edit.field === 'props' || edit.field === 'styles') {
		if (edit.key === undefined) return false;
		return (
			edit.field === 'props' ||
			edit.value === undefined ||
			typeof edit.value === 'string' ||
			typeof edit.value === 'number'
		);
	}
	if (edit.field === 'component') return typeof edit.value === 'string' && edit.value.length > 0;
	return edit.value === undefined || (typeof edit.value === 'object' && edit.value !== null && !Array.isArray(edit.value));
}

const serverEditsSchema = z.array(editSchema).min(1).max(MAX_SERVER_EDITS);

/**
 * Opérations de blocs envoyées par le serveur (assistant IA), contrôlées comme celles d'un
 * éditeur. Les champs de la page (titre, adresse) n'en font pas partie : ils ont leurs outils.
 */
export function parseServerEdits(value: unknown): EditOp[] | null {
	const parsed = serverEditsSchema.safeParse(value);
	if (!parsed.success) return null;
	const edits = parsed.data as EditOp[];
	return edits.every((edit) => edit.t !== 'page' && validEdit(edit)) ? edits : null;
}

/** Un assistant IA qui écrit sans connexion ouverte : montré parmi les présents, sur le bloc qu'il vient de toucher. */
export interface RoomGuest {
	clientId: string;
	name: string;
	block: string | null;
}

/** Numéro du lot d'un message, même refusé : son auteur doit savoir lequel retirer de sa file. */
export function messageSeq(raw: string): number {
	const match = /"seq"\s*:\s*(\d{1,15})/.exec(raw.slice(0, 200));
	return match ? Number(match[1]) : -1;
}

export function parseClientMessage(raw: string): ClientMessage | null {
	if (raw.length > MAX_MESSAGE_CHARS) return null;
	let value: unknown;
	try {
		value = JSON.parse(raw);
	} catch {
		return null;
	}
	const parsed = clientMessageSchema.safeParse(value);
	if (!parsed.success) return null;
	const message = parsed.data as ClientMessage;
	if (message.type === 'edits' && !message.edits.every(validEdit)) return null;
	return message;
}

function peerOf(state: SocketState): Peer {
	return {
		clientId: state.clientId,
		userId: state.userId,
		name: state.name,
		color: peerColor(state.userId),
		block: state.block
	};
}

export class RoomCore {
	private doc: RoomDoc | null = null;
	private revision = 0;
	private epoch = '';
	private n = 0;
	private savedN = 0;
	private dirty = new Set<DirtyField>();
	private dirtyEditors = new Set<string>();
	private flushTimer: unknown = null;
	private dirtySince: number | null = null;
	private lastRecoveryAt = 0;
	/** Réserve de débit de chaque compte, gardée d'une connexion à l'autre. */
	private rates = new Map<string, { messages: number; chars: number; at: number }>();
	/** Assistants IA affichés parmi les présents, chacun avec le minuteur qui le fera disparaître. */
	private guests = new Map<string, { peer: Peer; timer: unknown }>();
	/** Les traitements se suivent un par un : une lecture en base ne laisse passer aucun autre message. */
	private queue: Promise<unknown> = Promise.resolve();

	constructor(
		private readonly pageId: string,
		private readonly store: RoomStore,
		private readonly sockets: () => RoomSocket[],
		private readonly clock: RoomClock
	) {}

	private serial<T>(task: () => Promise<T>): Promise<T> {
		const run = this.queue.then(task, task);
		this.queue = run.catch(() => undefined);
		return run;
	}

	private peers(): Peer[] {
		const connected = this.sockets()
			.map((socket) => socket.getState())
			.filter((state): state is SocketState => state !== null && !state.viewer)
			.map(peerOf);
		return [...connected, ...[...this.guests.values()].map((guest) => guest.peer)];
	}

	/** Une personne a-t-elle la page ouverte ? Un assistant affiché parmi les présents ne compte pas. */
	private someoneConnected(): boolean {
		return this.sockets().some((socket) => socket.getState() !== null);
	}

	/** Affiche l'assistant sur le bloc qu'il vient de modifier, puis le retire après un silence. */
	private showGuest(guest: RoomGuest): void {
		const known = this.guests.get(guest.clientId);
		if (known) this.clock.clearTimer(known.timer);
		// Couleur tirée de l'assistant, pas du compte qui l'a connecté : on le distingue de son propriétaire.
		const userId = `assistant:${guest.clientId}`;
		const timer = this.clock.setTimer(() => {
			this.guests.delete(guest.clientId);
			this.broadcast({ type: 'presence', peers: this.peers() });
		}, GUEST_MS);
		this.guests.set(guest.clientId, {
			peer: { clientId: guest.clientId, userId, name: guest.name, color: peerColor(userId), block: guest.block },
			timer
		});
		this.broadcast({ type: 'presence', peers: this.peers() });
	}

	private broadcast(message: ServerMessage, except?: RoomSocket): void {
		const text = JSON.stringify(message);
		// Un aperçu ne reçoit que le contenu, sans l'auteur d'une modification, et le signal « les
		// commentaires ont changé », qui ne porte rien : ni les noms des présents, ni le reste.
		const forViewers =
			message.type === 'edits'
				? JSON.stringify({ ...message, from: SERVER_CLIENT, userId: '', seq: 0 } satisfies ServerMessage)
				: message.type === 'comments'
					? text
					: null;
		const now = this.clock.now();
		for (const socket of this.sockets()) {
			const state = socket.getState();
			if (socket === except || !state) continue;
			if (state.viewer && now >= state.sessionExpiresAt) {
				socket.close(CLOSE_UNAUTHORIZED, 'preview expired');
				continue;
			}
			if (state.viewer && !forViewers) continue;
			try {
				socket.send(state.viewer && forViewers ? forViewers : text);
			} catch {
				// Connexion déjà coupée : sa fermeture arrivera par `leave`.
			}
		}
	}

	/** La page en mémoire, relue en base quand personne ne l'a ouverte et que rien n'attend d'être enregistré. */
	private async current(othersConnected: boolean): Promise<RoomDoc> {
		if (this.doc && (othersConnected || this.dirty.size > 0)) return this.doc;
		const loaded = await this.store.load(this.pageId);
		if (!loaded) throw new RoomPageGone();
		// Une page écrite avant les salles peut avoir des blocs sans identifiant : ils en reçoivent un.
		this.doc = { ...loaded.doc, blocks: normalizeBlocks(loaded.doc.blocks) };
		this.revision = loaded.revision;
		this.epoch = crypto.randomUUID();
		this.n = 0;
		this.savedN = 0;
		return this.doc;
	}

	private markDirty(fields: Iterable<DirtyField>, editorId: string | null): void {
		for (const field of fields) this.dirty.add(field);
		if (editorId) this.dirtyEditors.add(editorId);
		const now = this.clock.now();
		this.dirtySince ??= now;
		const wait = Math.max(0, Math.min(FLUSH_IDLE_MS, this.dirtySince + FLUSH_MAX_MS - now));
		this.scheduleFlush(wait);
	}

	private scheduleFlush(delayMs: number): void {
		if (this.flushTimer !== null) this.clock.clearTimer(this.flushTimer);
		this.flushTimer = this.clock.setTimer(() => {
			this.flushTimer = null;
			void this.serial(() => this.flushNow()).catch(() => undefined);
		}, delayMs);
	}

	/** Écrit en base ce qui a changé depuis le dernier enregistrement. */
	private async flushNow(): Promise<void> {
		if (!this.doc || this.dirty.size === 0) return;
		if (this.flushTimer !== null) {
			this.clock.clearTimer(this.flushTimer);
			this.flushTimer = null;
		}
		const fields = this.dirty;
		const editors = this.dirtyEditors;
		const doc = this.doc;
		const n = this.n;
		this.dirty = new Set();
		this.dirtyEditors = new Set();
		this.dirtySince = null;

		const payload: UpdatePagePayload = {};
		if (fields.has('content')) payload.content = { blocks: doc.blocks };
		if (fields.has('title')) payload.title = doc.title;
		if (fields.has('slug')) payload.slug = doc.slug;
		if (fields.has('seo')) payload.seo = doc.seo;
		if (fields.has('is_homepage')) payload.is_homepage = doc.is_homepage;

		try {
			const page = await this.store.save(this.pageId, payload, [...editors]);
			this.revision = page.revision ?? this.revision;
			this.savedN = n;
			this.broadcast({ type: 'saved', epoch: this.epoch, n, revision: this.revision });
		} catch (err) {
			if (err instanceof RoomPageGone) {
				// Page supprimée pendant l'édition : plus rien à enregistrer, tout le monde sort.
				this.doc = null;
				for (const socket of this.sockets()) socket.close(CLOSE_GONE, 'page deleted');
				throw err;
			}
			// Rien n'est perdu : tout redevient à enregistrer, et la salle réessaie.
			for (const field of fields) this.dirty.add(field);
			for (const editor of editors) this.dirtyEditors.add(editor);
			this.dirtySince ??= this.clock.now();
			this.broadcast({ type: 'save_failed' });
			this.scheduleFlush(FLUSH_RETRY_MS);
			throw err;
		}
	}

	/** Applique des opérations validées ; rend celles qui ont réellement changé la page. */
	private apply(edits: EditOp[], editorId: string | null): EditOp[] | 'too_large' {
		const before = this.doc!;
		let doc = before;
		const accepted: EditOp[] = [];
		const fields = new Set<DirtyField>();
		for (const edit of edits) {
			const next = applyEdit(doc, edit);
			if (next === doc) continue;
			doc = next;
			accepted.push(edit);
			fields.add(edit.t === 'page' ? edit.field : 'content');
		}
		if (accepted.length === 0) return accepted;
		if (fields.has('content') && JSON.stringify(doc.blocks).length > MAX_CONTENT_CHARS) return 'too_large';
		// Un bloc sain inséré sous un parent profond, ou le centième d'une série, peut faire sortir la
		// page entière des bornes : elle ne se rouvrirait plus.
		if (accepted.some((edit) => edit.t === 'insert' || edit.t === 'move') && !isSoundTree(doc.blocks)) return 'too_large';
		this.doc = doc;
		this.n += 1;
		this.markDirty(fields, editorId);
		return accepted;
	}

	/**
	 * Avant qu'un bloc disparaisse alors que quelqu'un d'autre y travaille, le brouillon
	 * est gardé dans l'historique à son nom.
	 */
	private async keepWorkAboutToVanish(edits: EditOp[], author: SocketState): Promise<void> {
		const doc = this.doc;
		const removals = edits.filter((edit) => edit.t === 'remove').map((edit) => edit.id);
		if (!doc || removals.length === 0) return;
		if (this.clock.now() - this.lastRecoveryAt < RECOVERY_EVERY_MS) return;
		const affected = this.sockets()
			.map((socket) => socket.getState())
			.find(
				(state) =>
					state !== null &&
					state.userId !== author.userId &&
					state.block !== null &&
					blockLineage(doc.blocks, state.block).some((id) => removals.includes(id))
			);
		if (!affected) return;
		this.lastRecoveryAt = this.clock.now();
		await this.store.saveRecovery(this.pageId, { blocks: doc.blocks }, affected.userId);
	}

	/** Débite un message du compte. Faux quand sa réserve est épuisée : rien n'est alors débité. */
	private withinRate(userId: string, chars: number): boolean {
		const known = this.rates.get(userId);
		// Une horloge qui recule ne recrédite pas deux fois le même intervalle.
		const now = Math.max(this.clock.now(), known?.at ?? 0);
		const budget = known ?? { messages: RATE_MESSAGES_BURST, chars: RATE_CHARS_BURST, at: now };
		const seconds = Math.max(0, now - budget.at) / 1000;
		const messages = Math.min(RATE_MESSAGES_BURST, budget.messages + seconds * RATE_MESSAGES_PER_S);
		const available = Math.min(RATE_CHARS_BURST, budget.chars + seconds * RATE_CHARS_PER_S);
		const allowed = messages >= 1 && available >= chars;
		this.rates.set(userId, allowed ? { messages: messages - 1, chars: available - chars, at: now } : { messages, chars: available, at: now });
		return allowed;
	}

	/** Le compte a-t-il encore le droit d'écrire ? Sinon sa connexion est fermée. */
	private async stillAllowed(socket: RoomSocket, state: SocketState): Promise<boolean> {
		const now = this.clock.now();
		if (now >= state.sessionExpiresAt) {
			socket.close(CLOSE_UNAUTHORIZED, 'session expired');
			return false;
		}
		if (now - state.roleCheckedAt < ROLE_CHECK_MS) return true;
		const role = await this.store.roleOf(this.pageId, state.userId);
		if (!role || !roleAtLeast(role, 'author')) {
			socket.close(CLOSE_FORBIDDEN, 'role removed');
			return false;
		}
		socket.setState({ ...state, roleCheckedAt: now });
		return true;
	}

	// ============================================
	// Connexions
	// ============================================

	/** Nombre de personnes déjà présentes, pour refuser une salle pleine avant d'accepter la connexion. */
	isFull(): boolean {
		return this.sockets().filter((socket) => { const state = socket.getState(); return state !== null && !state.viewer; }).length >= MAX_PEERS;
	}

	/** Même garde pour les aperçus, qui ont leur propre plafond. */
	viewersFull(): boolean {
		return this.sockets().filter((socket) => socket.getState()?.viewer === true).length >= MAX_VIEWERS;
	}

	/** Accueille une connexion déjà acceptée et authentifiée. */
	join(socket: RoomSocket, who: Omit<SocketState, 'pageId' | 'block' | 'roleCheckedAt'>): Promise<void> {
		return this.serial(async () => {
			const others = this.sockets().some((other) => other !== socket && other.getState());
			let doc: RoomDoc;
			try {
				doc = await this.current(others);
			} catch (err) {
				socket.close(CLOSE_GONE, 'page not found');
				if (err instanceof RoomPageGone) return;
				throw err;
			}
			// Un arrivant part toujours d'un état enregistré : si la salle redémarre ensuite, il sait
			// ce qu'elle a perdu et le renvoie. Un échec est déjà annoncé et retenté par `flushNow`.
			if (this.dirty.size > 0) await this.flushNow().catch(() => undefined);
			doc = this.doc ?? doc;
			const state: SocketState = { ...who, pageId: this.pageId, block: null, roleCheckedAt: this.clock.now() };
			socket.setState(state);
			const init: ServerMessage = {
				type: 'init',
				epoch: this.epoch,
				n: this.n,
				savedN: this.savedN,
				revision: this.revision,
				doc,
				peers: state.viewer ? [] : this.peers(),
				you: peerOf(state)
			};
			socket.send(JSON.stringify(init));
			if (!state.viewer) this.broadcast({ type: 'presence', peers: this.peers() }, socket);
		});
	}

	leave(): Promise<void> {
		return this.serial(async () => {
			this.broadcast({ type: 'presence', peers: this.peers() });
			// Dernière personne partie : le brouillon est enregistré sans attendre.
			if (this.peers().length === 0) await this.flushNow();
		});
	}

	receive(socket: RoomSocket, raw: string): Promise<void> {
		return this.serial(async () => {
			const state = socket.getState();
			if (!state) return;
			if (state.viewer) {
				socket.close(CLOSE_FORBIDDEN, 'read only');
				return;
			}
			if (!this.withinRate(state.userId, raw.length)) {
				socket.close(CLOSE_FLOODED, 'too many messages');
				return;
			}
			const message = parseClientMessage(raw);
			if (!message) {
				const reason = raw.length > MAX_MESSAGE_CHARS ? 'too_large' : 'invalid';
				socket.send(JSON.stringify({ type: 'rejected', seq: messageSeq(raw), reason } satisfies ServerMessage));
				return;
			}
			if (!(await this.stillAllowed(socket, state))) return;

			if (message.type === 'presence') {
				socket.setState({ ...(socket.getState() ?? state), block: message.block });
				this.broadcast({ type: 'presence', peers: this.peers() });
				return;
			}

			try {
				await this.current(true);
			} catch (err) {
				socket.close(CLOSE_GONE, 'page not found');
				if (err instanceof RoomPageGone) return;
				throw err;
			}
			await this.keepWorkAboutToVanish(message.edits, state);
			const accepted = this.apply(message.edits, state.userId);
			if (accepted === 'too_large') {
				socket.send(JSON.stringify({ type: 'rejected', seq: message.seq, reason: 'too_large' } satisfies ServerMessage));
				return;
			}
			const echo: ServerMessage = {
				type: 'edits',
				epoch: this.epoch,
				from: state.clientId,
				userId: state.userId,
				seq: message.seq,
				n: this.n,
				edits: accepted
			};
			// Sans effet, le lot n'intéresse que son auteur, qui attend l'accusé de réception.
			if (accepted.length === 0) socket.send(JSON.stringify(echo));
			else this.broadcast(echo);
		});
	}

	// ============================================
	// Écritures venues du serveur (API, MCP, restauration, publication)
	// ============================================

	/** Applique une écriture ordinaire du brouillon, la diffuse et l'enregistre tout de suite. */
	applyPayload(payload: UpdatePagePayload, editorId: string | null, expectedRevision?: number): Promise<void> {
		return this.serial(async () => {
			const doc = await this.current(this.someoneConnected());
			await this.flushNow();
			if (expectedRevision !== undefined && expectedRevision !== this.revision) throw new RoomConflict(this.revision);

			const wanted: RoomDoc = {
				blocks: payload.content ? normalizeBlocks(payload.content.blocks) : doc.blocks,
				title: payload.title ?? doc.title,
				slug: payload.slug ?? doc.slug,
				seo: payload.seo ?? doc.seo,
				is_homepage: payload.is_homepage ?? doc.is_homepage
			};
			const accepted = this.apply(diffDocs(doc, wanted), editorId);
			if (accepted === 'too_large') throw new Error('Contenu de la page trop volumineux.');
			if (accepted.length > 0) {
				this.broadcast({
					type: 'edits',
					epoch: this.epoch,
					from: SERVER_CLIENT,
					userId: editorId ?? '',
					seq: 0,
					n: this.n,
					edits: accepted
				});
			}
			await this.flushNow();
		});
	}

	/**
	 * Applique des opérations de blocs venues du serveur (assistant IA), sans remplacer la page :
	 * ce que les éditeurs ouverts n'ont pas encore enregistré reste en place. Rend le nombre
	 * d'opérations qui ont changé la page et la révision enregistrée.
	 */
	applyEdits(edits: EditOp[], editorId: string | null, guest?: RoomGuest): Promise<{ applied: number; revision: number; saved: boolean }> {
		return this.serial(async () => {
			await this.current(this.someoneConnected());
			const accepted = this.apply(edits, editorId);
			if (accepted === 'too_large') throw new RoomTooLarge();
			if (accepted.length > 0) {
				this.broadcast({
					type: 'edits',
					epoch: this.epoch,
					from: SERVER_CLIENT,
					userId: editorId ?? '',
					seq: 0,
					n: this.n,
					edits: accepted
				});
			}
			if (guest) this.showGuest(guest);
			// Un enregistrement en échec ne défait rien : les opérations sont dans la salle, déjà vues des
			// éditeurs, et la salle réessaie seule. Le dire à l'appelant évite qu'il rejoue une insertion.
			const saved = await this.flushNow().then(
				() => true,
				(err) => {
					if (err instanceof RoomPageGone) throw err;
					return false;
				}
			);
			return { applied: accepted.length, revision: this.revision, saved };
		});
	}

	/** Enregistre en base tout ce qui attend (avant de publier, restaurer ou garder une version). */
	flush(): Promise<void> {
		return this.serial(() => this.flushNow());
	}

	/** La base a changé sans passer par la salle (version restaurée) : les éditeurs ouverts suivent. */
	reload(): Promise<void> {
		return this.serial(async () => {
			const previous = this.doc;
			const loaded = await this.store.load(this.pageId);
			if (!loaded) throw new RoomPageGone();
			this.revision = loaded.revision;
			if (!previous) return;
			const fresh = { ...loaded.doc, blocks: normalizeBlocks(loaded.doc.blocks) };
			this.doc = fresh;
			const edits = diffDocs(previous, fresh);
			if (edits.length === 0) return;
			this.n += 1;
			this.savedN = this.n;
			this.broadcast({ type: 'edits', epoch: this.epoch, from: SERVER_CLIENT, userId: '', seq: 0, n: this.n, edits });
			this.broadcast({ type: 'saved', epoch: this.epoch, n: this.n, revision: this.revision });
		});
	}

	/** Les commentaires de la page ont changé : les éditeurs et les aperçus ouverts relisent la liste. */
	announceComments(): Promise<void> {
		return this.serial(async () => {
			this.broadcast({ type: 'comments' });
		});
	}

	announcePublished(userId: string, by: string): Promise<void> {
		return this.serial(async () => {
			this.broadcast({ type: 'published', userId, by });
		});
	}
}
