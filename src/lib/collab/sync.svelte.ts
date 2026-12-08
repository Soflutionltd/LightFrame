/**
 * LIGHTFRAME — Synchronisation de l'éditeur de page avec le serveur.
 *
 * Deux modes, choisis à l'ouverture de la page :
 *  - `room` : la page a une salle (Durable Object). Chaque changement part en opération,
 *    ceux des autres arrivent en direct, la saisie continue hors ligne et repart à la
 *    reconnexion. La salle enregistre le brouillon pour tout le monde. Un onglet oublié
 *    (voir `dormancy.ts`) ferme sa connexion une fois son travail enregistré, et la rouvre
 *    au premier geste.
 *  - `http` : pas de salle sur cette instance (ou WebSocket impossible). Le brouillon est
 *    enregistré automatiquement, et refusé s'il a changé ailleurs entre-temps.
 *
 * L'éditeur appelle `observe()` à chaque changement de la page ; le reste est interne.
 */

import { editor } from '#lib/stores/editor.svelte.js';
import { history } from '#lib/stores/history.svelte.js';
import type { Block, Page } from '#lib/types/index.js';
import { Dormancy } from './dormancy';
import { applyEdits, blockLineage, compactEdits, diffDocs, reuseBlocks, allBlockIds, type EditOp, type RoomDoc } from './ops';
import {
	CLOSE_FLOODED,
	CLOSE_FORBIDDEN,
	CLOSE_GONE,
	CLOSE_UNAUTHORIZED,
	PING,
	PONG,
	type ClientMessage,
	type Peer,
	type ServerMessage
} from './protocol';

export type SyncMode = 'room' | 'http';

/** Ce que l'éditeur affiche à côté du titre de la page. */
export type SaveState = 'saved' | 'saving' | 'offline' | 'conflict' | 'error';

/** Pourquoi la connexion à la salle s'est arrêtée pour de bon. */
export type RoomStop = 'session' | 'forbidden' | 'gone';

export type SyncNotice =
	| { kind: 'rejected'; reason: 'too_large' | 'invalid' }
	| { kind: 'published'; by: string }
	| { kind: 'stopped'; reason: RoomStop }
	| { kind: 'save_failed' }
	/** Un changement visait un bloc dont `by` a la main : il n'a pas été appliqué. */
	| { kind: 'locked'; by: string };

interface Batch {
	seq: number;
	edits: EditOp[];
}

/** Délai avant d'envoyer les opérations en attente : la frappe part par petits lots. */
const SEND_DELAY_MS = 120;
const AUTOSAVE_IDLE_MS = 2_500;
const AUTOSAVE_MAX_MS = 15_000;
const PING_EVERY_MS = 20_000;
const PONG_WITHIN_MS = 10_000;
/** « Hors ligne » ne s'affiche qu'après ce délai : une coupure brève ne se voit pas. */
const OFFLINE_AFTER_MS = 5_000;
const RECONNECT_MAX_MS = 15_000;
/** Après une fermeture pour débit dépassé : le temps que la salle rende de la réserve. */
const FLOODED_WAIT_MS = 5_000;
/** Sans aucune connexion réussie après ces essais, l'éditeur passe à l'enregistrement classique. */
const ROOM_ATTEMPTS_BEFORE_HTTP = 3;
const SETTLE_TIMEOUT_MS = 15_000;
/** Avant de s'endormir : rythme de la vérification que tout est confirmé et enregistré. */
const SLEEP_RETRY_MS = 1_000;
/** Enregistrement en base qui tarde (la salle réessaie seule) : on s'endort quand même. */
const SLEEP_SAVE_WAIT_MS = 20_000;
/** La salle refuse un message plus long (1 000 000) : un lot trop gros n'est pas envoyé du tout. */
const MAX_BATCH_CHARS = 900_000;
/** Réponses qui ne changeront pas en réessayant : session finie, accès retiré, page supprimée. */
const FINAL_STATUS: Record<number, RoomStop> = { 401: 'session', 403: 'forbidden', 404: 'gone' };

function docOf(page: Page): RoomDoc {
	return {
		blocks: page.content.blocks,
		title: page.title,
		slug: page.slug,
		seo: page.seo,
		is_homepage: page.is_homepage
	};
}

function sameFields(a: RoomDoc, b: RoomDoc): boolean {
	return (
		a.title === b.title &&
		a.slug === b.slug &&
		a.is_homepage === b.is_homepage &&
		(a.seo === b.seo || JSON.stringify(a.seo) === JSON.stringify(b.seo))
	);
}

export class SyncOffline extends Error {
	constructor() {
		super('offline');
	}
}

export class SyncConflict extends Error {
	constructor() {
		super('conflict');
	}
}

class PageSync {
	mode = $state<SyncMode>('http');
	/** Faux tant que rien n'est branché (page de démonstration, stockage en lecture seule). */
	active = $state(false);
	/** Les autres personnes présentes dans la page (mode `room`). */
	peers = $state<Peer[]>([]);
	me = $state<Peer | null>(null);
	/** Brouillon du serveur quand le nôtre a été refusé (mode `http`). */
	conflict = $state<Page | null>(null);
	lastSavedAt = $state<Date | null>(null);
	notice = $state<SyncNotice | null>(null);

	private pageId = '';
	private clientId = '';
	private revision = 0;

	/** Ce que l'éditeur affiche, tel que la synchronisation l'a vu pour la dernière fois. */
	private view: RoomDoc | null = null;

	// -- mode room --
	private socket: WebSocket | null = null;
	private connected = $state(false);
	private everConnected = false;
	private attempts = 0;
	private stopped = $state<RoomStop | null>(null);
	private disconnectedLong = $state(false);
	private confirmed: RoomDoc | null = null;
	/** `confirmed` au moment du dernier enregistrement en base annoncé par la salle. */
	private savedDoc: RoomDoc | null = null;
	private epoch = '';
	private seq = 0;
	private pending: Batch[] = [];
	private buffer: EditOp[] = [];
	private unsettled = $state(0);
	private unsaved = $state(false);
	/** Avance à chaque changement des commentaires de la page annoncé par la salle. */
	commentsVersion = $state(0);
	private selection: string | null = null;
	private sendTimer: ReturnType<typeof setTimeout> | null = null;
	private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
	private offlineTimer: ReturnType<typeof setTimeout> | null = null;
	private pingTimer: ReturnType<typeof setInterval> | null = null;
	private pongTimer: ReturnType<typeof setTimeout> | null = null;
	/** Onglet endormi, connexion fermée volontairement. */
	private dormant = $state(false);
	private dormancy: Dormancy | null = null;
	private sleepTimer: ReturnType<typeof setTimeout> | null = null;
	private sleepSince: number | null = null;

	// -- mode http --
	private dirty = $state(false);
	private saving = $state(false);
	private failed = $state(false);
	private dirtySince: number | null = null;
	private autosaveTimer: ReturnType<typeof setTimeout> | null = null;
	private inFlight: Promise<void> | null = null;

	state: SaveState = $derived.by(() => {
		if (this.conflict) return 'conflict';
		if (this.stopped) return 'error';
		if (this.mode === 'room') {
			if (this.dormant) return this.unsettled > 0 || this.unsaved ? 'saving' : 'saved';
			if (!this.connected) return this.disconnectedLong ? 'offline' : 'saving';
			return this.unsettled > 0 || this.unsaved ? 'saving' : 'saved';
		}
		if (this.failed) return 'offline';
		return this.dirty || this.saving ? 'saving' : 'saved';
	});

	/** Tout est-il arrivé au serveur ? Sinon quitter la page perdrait du travail. */
	get hasUnsentWork(): boolean {
		return this.mode === 'room' ? this.unsettled > 0 : this.dirty || this.saving;
	}

	// ============================================
	// Cycle de vie
	// ============================================

	start(page: Page, opts: { room: boolean }): void {
		this.stop();
		this.pageId = page.id;
		this.revision = page.revision ?? 0;
		this.view = docOf(page);
		this.confirmed = this.view;
		this.savedDoc = this.view;
		this.clientId = crypto.randomUUID();
		this.mode = opts.room && typeof WebSocket !== 'undefined' ? 'room' : 'http';
		this.active = true;
		window.addEventListener('online', this.onOnline);
		window.addEventListener('pagehide', this.onPageHide);
		if (this.mode === 'room') {
			this.dormancy = new Dormancy({ sleep: () => this.sleep(), wake: () => this.wake() });
			this.dormancy.start();
			this.connect();
		}
	}

	stop(): void {
		if (!this.active) return;
		this.active = false;
		window.removeEventListener('online', this.onOnline);
		window.removeEventListener('pagehide', this.onPageHide);
		this.dormancy?.stop();
		this.dormancy = null;
		for (const timer of [this.sendTimer, this.reconnectTimer, this.offlineTimer, this.pongTimer, this.autosaveTimer, this.sleepTimer]) {
			if (timer) clearTimeout(timer);
		}
		if (this.pingTimer) clearInterval(this.pingTimer);
		this.sendTimer = this.reconnectTimer = this.offlineTimer = this.pongTimer = this.autosaveTimer = this.sleepTimer = null;
		this.dormant = false;
		this.sleepSince = null;
		this.pingTimer = null;
		const socket = this.socket;
		this.socket = null;
		socket?.close(1000, 'editor closed');
		this.peers = [];
		this.me = null;
		this.conflict = null;
		this.notice = null;
		this.connected = false;
		this.everConnected = false;
		this.attempts = 0;
		this.stopped = null;
		this.disconnectedLong = false;
		this.pending = [];
		this.buffer = [];
		this.unsettled = 0;
		this.unsaved = false;
		this.selection = null;
		this.dirty = false;
		this.saving = false;
		this.failed = false;
		this.dirtySince = null;
		this.view = this.confirmed = this.savedDoc = null;
	}

	private onOnline = () => {
		if (this.mode === 'room') {
			if (!this.connected && !this.stopped && !this.dormant) this.connect();
		} else if (this.dirty) {
			this.scheduleAutosave(0);
		}
	};

	/** Fermeture de l'onglet : ce qui attend part tout de suite, sans attendre les minuteries. */
	private onPageHide = () => {
		if (this.mode === 'room') {
			this.flushBuffer();
			return;
		}
		const page = editor.page;
		if (!page || !this.dirty || this.conflict) return;
		// Dernier envoi d'un onglet qui se ferme : personne n'est plus là pour en lire l'échec.
		// (Le navigateur limite ce type d'envoi à 64 Ko ; au-delà, la confirmation de fermeture a prévenu.)
		void fetch(`/api/pages/${this.pageId}`, {
			method: 'PUT',
			keepalive: true,
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(this.draftBody(page))
		}).catch(() => undefined);
	};

	// ============================================
	// Changements locaux
	// ============================================

	/** À appeler à chaque changement de `editor.page` (y compris Annuler et Rétablir). */
	observe(page: Page): void {
		if (!this.active || !this.view || page.id !== this.pageId) return;
		const next = docOf(page);
		if (next.blocks === this.view.blocks && sameFields(next, this.view)) return;
		if (this.mode === 'http') {
			this.view = next;
			this.markDirty();
			return;
		}
		const edits = diffDocs(this.view, next);
		this.view = next;
		if (edits.length === 0) return;
		// Un changement fait dans la page : quelqu'un est là, la connexion se rouvre.
		this.dormancy?.touch();
		this.buffer.push(...edits);
		this.unsettled = this.pending.length + 1;
		this.sendTimer ??= setTimeout(() => this.flushBuffer(), SEND_DELAY_MS);
	}

	/** Bloc sélectionné, montré aux autres personnes. */
	setSelection(blockId: string | null): void {
		if (this.selection === blockId) return;
		this.selection = blockId;
		if (this.mode === 'room' && this.connected) this.send({ type: 'presence', block: blockId });
	}

	/** Qui, parmi les autres, a la main sur ce bloc : ses réglages ne sont pas modifiables ici. */
	holderOf(blockId: string | null): Peer | null {
		if (!blockId || this.mode !== 'room') return null;
		return blockHolder(this.peers, blockId);
	}

	/**
	 * Prend la main sur un bloc. La salle vérifie que celui qui l'avait est toujours celui affiché
	 * ici ; sinon rien ne change et la liste des présents se met à jour.
	 */
	takeOver(blockId: string): void {
		if (this.mode !== 'room' || !this.connected) return;
		this.selection = blockId;
		this.send({ type: 'take', block: blockId, expected: this.holderOf(blockId)?.clientId ?? null });
	}

	/** Le serveur vient de rendre cette page (restauration) : elle devient la référence. */
	adopt(page: Page): void {
		if (!this.active) return;
		this.revision = page.revision ?? this.revision;
		if (this.mode === 'room') return;
		this.view = docOf(page);
		this.dirty = false;
		this.dirtySince = null;
		this.conflict = null;
		this.lastSavedAt = new Date();
	}

	clearNotice(): void {
		this.notice = null;
	}

	// ============================================
	// Mode room
	// ============================================

	private send(message: ClientMessage): void {
		if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
	}

	private flushBuffer(): void {
		if (this.sendTimer) clearTimeout(this.sendTimer);
		this.sendTimer = null;
		if (this.buffer.length === 0) return;
		const batch: Batch = { seq: ++this.seq, edits: compactEdits(this.buffer) };
		this.buffer = [];
		if (JSON.stringify(batch).length > MAX_BATCH_CHARS) {
			// Jamais envoyé : la page revient à ce que la salle connaît, et la personne est prévenue.
			this.unsettled = this.pending.length;
			this.notice = { kind: 'rejected', reason: 'too_large' };
			this.rebase(null);
			return;
		}
		this.pending.push(batch);
		this.unsettled = this.pending.length;
		this.send({ type: 'edits', ...batch });
	}

	/** Accès à la page vu par une requête ordinaire, quand la connexion temps réel est refusée d'emblée. */
	private async finalRefusal(): Promise<RoomStop | null> {
		try {
			const res = await fetch(`/api/pages/${this.pageId}`);
			return FINAL_STATUS[res.status] ?? null;
		} catch {
			return null;
		}
	}

	private halt(reason: RoomStop): void {
		if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
		if (this.autosaveTimer) clearTimeout(this.autosaveTimer);
		this.reconnectTimer = this.autosaveTimer = null;
		this.stopped = reason;
		this.notice = { kind: 'stopped', reason };
	}

	private connect(): void {
		if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
		this.reconnectTimer = null;
		if (!this.active || this.stopped || this.dormant || this.socket || this.mode !== 'room') return;
		const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
		const socket = new WebSocket(`${scheme}//${location.host}/api/pages/${this.pageId}/room?client=${this.clientId}`);
		this.socket = socket;
		this.attempts += 1;
		socket.addEventListener('message', (event) => {
			if (this.socket === socket && typeof event.data === 'string') this.onMessage(event.data);
		});
		socket.addEventListener('close', (event) => {
			if (this.socket === socket) this.onClose(event.code);
		});
	}

	private onClose(code: number): void {
		const opened = this.connected;
		this.socket = null;
		this.connected = false;
		this.peers = [];
		if (this.pingTimer) clearInterval(this.pingTimer);
		if (this.pongTimer) clearTimeout(this.pongTimer);
		this.pingTimer = this.pongTimer = null;
		if (!this.active || this.dormant) return;

		const reason: RoomStop | null =
			code === CLOSE_UNAUTHORIZED ? 'session' : code === CLOSE_FORBIDDEN ? 'forbidden' : code === CLOSE_GONE ? 'gone' : null;
		if (reason) {
			this.halt(reason);
			return;
		}
		// Refusée avant d'être ouverte, la connexion ne dit pas pourquoi : une requête ordinaire le dit.
		if (!opened) {
			void this.finalRefusal().then((refusal) => {
				if (refusal && this.active && !this.connected) this.halt(refusal);
			});
		}
		// Navigateur ou réseau sans WebSocket : l'enregistrement classique prend le relais.
		if (!this.everConnected && this.attempts >= ROOM_ATTEMPTS_BEFORE_HTTP) {
			this.fallBackToHttp();
			return;
		}
		this.offlineTimer ??= setTimeout(() => {
			this.offlineTimer = null;
			if (!this.connected) this.disconnectedLong = true;
		}, OFFLINE_AFTER_MS);
		const backoff = Math.min(RECONNECT_MAX_MS, 500 * 2 ** Math.min(this.attempts, 5));
		const wait = code === CLOSE_FLOODED ? Math.max(FLOODED_WAIT_MS, backoff) : backoff;
		this.reconnectTimer = setTimeout(() => this.connect(), wait);
	}

	/** L'onglet s'endort : la connexion se ferme dès que la salle a tout confirmé et enregistré. */
	private sleep(): void {
		this.sleepSince ??= Date.now();
		if (this.sleepTimer) clearTimeout(this.sleepTimer);
		this.sleepTimer = null;
		if (this.mode !== 'room' || this.dormant || this.stopped) return;
		this.flushBuffer();
		const confirming = this.pending.length > 0 || this.buffer.length > 0;
		const saving = this.unsaved && Date.now() - this.sleepSince < SLEEP_SAVE_WAIT_MS;
		// Hors ligne avec du travail en attente : les essais de reconnexion continuent.
		if (confirming || (this.connected && saving)) {
			this.sleepTimer = setTimeout(() => this.sleep(), SLEEP_RETRY_MS);
			return;
		}
		this.dormant = true;
		this.sleepSince = null;
		for (const timer of [this.reconnectTimer, this.offlineTimer]) if (timer) clearTimeout(timer);
		this.reconnectTimer = this.offlineTimer = null;
		this.disconnectedLong = false;
		const socket = this.socket;
		if (socket) {
			// Fermée ici même : `onClose` ne verra pas cette socket, il faut faire son travail.
			this.socket = null;
			this.onClose(1000);
			socket.close(1000, 'asleep');
		}
	}

	/** L'onglet revient : la connexion se rouvre, la salle renvoie l'état de la page. */
	private wake(): void {
		if (this.sleepTimer) clearTimeout(this.sleepTimer);
		this.sleepTimer = null;
		this.sleepSince = null;
		if (!this.dormant) return;
		this.dormant = false;
		this.attempts = 0;
		this.connect();
	}

	private fallBackToHttp(): void {
		this.mode = 'http';
		this.pending = [];
		this.buffer = [];
		this.unsettled = 0;
		const page = editor.page;
		if (!page) return;
		// Ce qui n'était pas parti reste à enregistrer.
		const untouched = this.confirmed !== null && diffDocs(this.confirmed, docOf(page)).length === 0;
		this.view = docOf(page);
		if (!untouched) this.markDirty();
	}

	private onMessage(raw: string): void {
		if (raw === PONG) {
			if (this.pongTimer) clearTimeout(this.pongTimer);
			this.pongTimer = null;
			return;
		}
		const message = JSON.parse(raw) as ServerMessage;
		// Un changement local pas encore vu doit entrer dans la file avant de recalculer la page.
		if (editor.page) this.observe(editor.page);

		switch (message.type) {
			case 'init':
				this.onInit(message);
				break;
			case 'edits':
				this.onEdits(message);
				break;
			case 'presence':
				this.peers = message.peers.filter((peer) => peer.clientId !== this.clientId);
				this.me = message.peers.find((peer) => peer.clientId === this.clientId) ?? this.me;
				break;
			case 'locked':
				this.notice = { kind: 'locked', by: message.by };
				break;
			case 'saved':
				this.epoch = message.epoch;
				this.revision = message.revision;
				this.savedDoc = this.confirmed;
				this.unsaved = false;
				this.lastSavedAt = new Date();
				break;
			case 'save_failed':
				this.notice = { kind: 'save_failed' };
				break;
			case 'comments':
				this.commentsVersion += 1;
				break;
			case 'published':
				if (message.userId !== this.me?.userId) this.notice = { kind: 'published', by: message.by };
				void this.refreshPublished();
				break;
			case 'rejected': {
				// Sans numéro lisible, le lot refusé est le plus ancien en attente : la salle les traite dans l'ordre.
				const refused = this.pending.some((batch) => batch.seq === message.seq) ? message.seq : this.pending[0]?.seq;
				this.pending = this.pending.filter((batch) => batch.seq !== refused);
				this.unsettled = this.pending.length + (this.buffer.length > 0 ? 1 : 0);
				this.notice = { kind: 'rejected', reason: message.reason };
				this.rebase(null);
				break;
			}
		}
	}

	private onInit(message: Extract<ServerMessage, { type: 'init' }>): void {
		const firstTime = !this.everConnected;
		// La salle a relu la page en base : ce qu'elle avait confirmé sans l'enregistrer est renvoyé.
		const lost =
			!firstTime && message.epoch !== this.epoch && this.confirmed && this.savedDoc && this.confirmed !== this.savedDoc
				? diffDocs(this.savedDoc, this.confirmed)
				: [];
		this.everConnected = true;
		this.connected = true;
		this.disconnectedLong = false;
		this.attempts = 0;
		if (this.offlineTimer) clearTimeout(this.offlineTimer);
		this.offlineTimer = null;

		this.epoch = message.epoch;
		this.revision = message.revision;
		this.me = message.you;
		this.peers = message.peers.filter((peer) => peer.clientId !== this.clientId);
		// Ce qui a changé côté salle depuis notre dernière vue (page ouverte avant, coupure réseau).
		const drift = this.confirmed ? diffDocs(this.confirmed, message.doc) : [];
		this.confirmed = message.doc;
		this.savedDoc = message.n === message.savedN ? message.doc : null;
		this.unsaved = message.n !== message.savedN;
		if (lost.length > 0) this.pending.unshift({ seq: ++this.seq, edits: lost });
		this.unsettled = this.pending.length + (this.buffer.length > 0 ? 1 : 0);
		this.rebase(drift.length > 0 ? drift : null);

		for (const batch of this.pending) this.send({ type: 'edits', ...batch });
		if (this.selection) this.send({ type: 'presence', block: this.selection });
		this.pingTimer = setInterval(() => this.ping(), PING_EVERY_MS);
	}

	private ping(): void {
		const socket = this.socket;
		if (!socket || socket.readyState !== WebSocket.OPEN) return;
		socket.send(PING);
		this.pongTimer ??= setTimeout(() => {
			this.pongTimer = null;
			// Connexion morte sans que le navigateur le sache : on repart sur une neuve.
			if (this.socket === socket) socket.close(4000, 'no pong');
		}, PONG_WITHIN_MS);
	}

	private onEdits(message: Extract<ServerMessage, { type: 'edits' }>): void {
		if (!this.confirmed) return;
		this.epoch = message.epoch;
		const mine = message.from === this.clientId;
		if (mine) {
			this.pending = this.pending.filter((batch) => batch.seq !== message.seq);
			this.unsettled = this.pending.length + (this.buffer.length > 0 ? 1 : 0);
		}
		if (message.edits.length === 0) return;
		this.confirmed = applyEdits(this.confirmed, message.edits);
		this.unsaved = true;
		this.rebase(mine ? null : message.edits);
	}

	/**
	 * Recalcule la page affichée : ce que la salle a confirmé, plus nos opérations en attente.
	 * `remote` : opérations des autres, à reporter aussi dans la pile Annuler pour qu'un
	 * retour en arrière ne défasse que nos propres modifications.
	 */
	private rebase(remote: EditOp[] | null): void {
		const page = editor.page;
		if (!page || !this.confirmed || !this.view) return;
		if (remote) history.transform((content) => ({ blocks: applyEdits({ ...this.view!, blocks: content.blocks }, remote).blocks }));

		const waiting = [...this.pending.flatMap((batch) => batch.edits), ...this.buffer];
		const next = applyEdits(this.confirmed, waiting);
		const blocks = reuseBlocks(this.view.blocks, next.blocks);
		if (blocks === this.view.blocks && sameFields(next, this.view)) return;

		this.view = { ...next, blocks };
		editor.page = {
			...page,
			title: next.title,
			slug: next.slug,
			seo: next.seo,
			is_homepage: next.is_homepage,
			content: { ...page.content, blocks }
		};
		const ids = allBlockIds(blocks);
		if (editor.selectedBlockId && !ids.has(editor.selectedBlockId)) editor.selectBlock(null);
		if (editor.hoveredBlockId && !ids.has(editor.hoveredBlockId)) editor.hoverBlock(null);
	}

	private async refreshPublished(): Promise<void> {
		const res = await fetch(`/api/pages/${this.pageId}`);
		if (!res.ok) return;
		const body = (await res.json()) as { page: Page };
		const page = editor.page;
		if (!page || page.id !== body.page.id) return;
		editor.page = { ...page, status: body.page.status, published_content: body.page.published_content };
	}

	// ============================================
	// Mode http
	// ============================================

	private draftBody(page: Page, extra: Record<string, unknown> = {}): Record<string, unknown> {
		return {
			content: page.content,
			title: page.title,
			slug: page.slug,
			seo: page.seo,
			is_homepage: page.is_homepage,
			expected_revision: this.revision,
			...extra
		};
	}

	private markDirty(): void {
		this.dirty = true;
		const now = Date.now();
		this.dirtySince ??= now;
		if (this.conflict || this.stopped) return;
		this.scheduleAutosave(Math.max(0, Math.min(AUTOSAVE_IDLE_MS, this.dirtySince + AUTOSAVE_MAX_MS - now)));
	}

	private scheduleAutosave(delayMs: number): void {
		if (this.autosaveTimer) clearTimeout(this.autosaveTimer);
		this.autosaveTimer = setTimeout(() => {
			this.autosaveTimer = null;
			// Un échec reste affiché par `state` et sera retenté : rien à remonter ici.
			void this.put().catch(() => undefined);
		}, delayMs);
	}

	/** Envoie le brouillon. Une seule requête à la fois : la suivante part avec la révision rendue. */
	private put(extra: Record<string, unknown> = {}): Promise<void> {
		const run = (this.inFlight ?? Promise.resolve()).then(() => this.putNow(extra));
		// La file d'attente ne retient pas l'échec : il revient à l'appelant par `run`.
		const settled = run.then(
			() => undefined,
			() => undefined
		);
		this.inFlight = settled;
		void settled.then(() => {
			if (this.inFlight === settled) this.inFlight = null;
		});
		return run;
	}

	private async putNow(extra: Record<string, unknown>): Promise<void> {
		const page = editor.page;
		if (!page || page.id !== this.pageId) return;
		if (this.autosaveTimer) clearTimeout(this.autosaveTimer);
		this.autosaveTimer = null;
		const sent = docOf(page);
		this.saving = true;
		try {
			let res: Response;
			try {
				res = await fetch(`/api/pages/${this.pageId}`, {
					method: 'PUT',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify(this.draftBody(page, extra))
				});
			} catch {
				this.failed = true;
				this.scheduleAutosave(AUTOSAVE_MAX_MS);
				throw new SyncOffline();
			}
			const body = (await res.json().catch(() => null)) as { page?: Page; message?: string; code?: string } | null;
			if (res.status === 409 && body?.page) {
				this.failed = false;
				this.conflict = body.page;
				throw new SyncConflict();
			}
			if (!res.ok || !body?.page) {
				this.failed = true;
				const refusal = FINAL_STATUS[res.status];
				// Session finie ou accès retiré : réessayer ne servirait à rien.
				if (refusal) this.halt(refusal);
				else this.scheduleAutosave(AUTOSAVE_MAX_MS);
				throw new Error(body?.message ?? `HTTP ${res.status}`);
			}
			this.failed = false;
			this.conflict = null;
			this.revision = body.page.revision ?? this.revision;
			this.lastSavedAt = new Date();
			// Modifiée pendant l'envoi : il reste quelque chose à enregistrer.
			const current = editor.page ? docOf(editor.page) : sent;
			if (current.blocks === sent.blocks && sameFields(current, sent)) {
				this.dirty = false;
				this.dirtySince = null;
			} else {
				this.dirtySince = Date.now();
				this.scheduleAutosave(AUTOSAVE_IDLE_MS);
			}
		} finally {
			this.saving = false;
		}
	}

	/** Après un refus : reprendre le brouillon du serveur. Le nôtre reste dans l'historique. */
	async takeTheirs(): Promise<void> {
		const theirs = this.conflict;
		const page = editor.page;
		if (!theirs || !page) return;
		const res = await fetch(`/api/pages/${this.pageId}/versions`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ kind: 'recovery', content: page.content })
		});
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		editor.loadPage(theirs);
		history.initialize();
		this.adopt(theirs);
	}

	/** Après un refus : garder le nôtre. Le brouillon du serveur reste dans l'historique. */
	async keepMine(): Promise<void> {
		if (!this.conflict) return;
		this.revision = this.conflict.revision ?? this.revision;
		this.conflict = null;
		await this.put({ overwrite: true });
	}

	// ============================================
	// Avant de publier, restaurer ou garder une version
	// ============================================

	/**
	 * Attend que tout notre travail soit arrivé au serveur.
	 * @throws SyncOffline hors ligne, SyncConflict si le brouillon a été refusé.
	 */
	async settle(): Promise<void> {
		if (!this.active) return;
		if (this.conflict) throw new SyncConflict();
		if (editor.page) this.observe(editor.page);
		if (this.mode === 'http') {
			if (this.dirty || this.saving) await this.put();
			return;
		}
		if (this.dormant) {
			// Passer par le sommeil de l'onglet le garde d'accord avec la connexion.
			this.dormancy?.touch();
			if (this.dormant) this.wake();
		}
		this.flushBuffer();
		const deadline = Date.now() + SETTLE_TIMEOUT_MS;
		while (this.pending.length > 0 || this.buffer.length > 0) {
			// Une connexion en cours d'ouverture (réveil) a le temps d'arriver.
			if (this.stopped || (!this.connected && !this.socket) || Date.now() > deadline) throw new SyncOffline();
			await new Promise((resolve) => setTimeout(resolve, 50));
		}
	}

	/** Enregistrement demandé (Cmd+S) : le brouillon entre aussi dans l'historique. `false` s'il y est déjà. */
	async saveVersion(): Promise<boolean> {
		if (!this.active) return false;
		if (this.mode === 'http' && (this.dirty || this.saving)) {
			await this.put();
		} else {
			await this.settle();
		}
		const res = await fetch(`/api/pages/${this.pageId}/versions`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ kind: 'save' })
		});
		const body = (await res.json().catch(() => null)) as { version_id?: string | null; message?: string } | null;
		if (!res.ok) throw new Error(body?.message ?? `HTTP ${res.status}`);
		return Boolean(body?.version_id);
	}
}

export const sync = new PageSync();

/** La personne (ou l'assistant) qui a la main sur ce bloc, parmi `peers`. */
export function blockHolder(peers: Peer[], blockId: string): Peer | null {
	// Une salle d'avant la prise de main n'envoie pas `holds` (mise à jour progressive).
	return peers.find((peer) => peer.holds?.includes(blockId)) ?? null;
}

/** Quelqu'un parmi `peers` a-t-il la main sur ce bloc ou sur un bloc qu'il contient ? Sa suppression serait refusée. */
export function holdsWithin(peers: Peer[], blocks: Block[], blockId: string): Peer | null {
	return peers.find((peer) => peer.holds?.some((held) => blockLineage(blocks, held).includes(blockId))) ?? null;
}

/** Blocs sélectionnés par les autres personnes : un bloc, une personne affichée. */
export function peersByBlock(peers: Peer[], blocks: Block[]): Map<string, Peer> {
	const ids = allBlockIds(blocks);
	const byBlock = new Map<string, Peer>();
	for (const peer of peers) {
		if (peer.block && ids.has(peer.block) && !byBlock.has(peer.block)) byBlock.set(peer.block, peer);
	}
	return byBlock;
}
