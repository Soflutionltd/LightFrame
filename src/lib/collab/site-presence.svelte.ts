/**
 * LIGHTFRAME — Présence d'un onglet de l'administration : se signaler à la salle du site, suivre
 * qui est là, les assistants actifs et les messages.
 *
 * Avec une salle (Durable Object), une connexion WebSocket mise en sommeil entre deux messages.
 * Sans salle, un signalement toutes les 30 secondes à l'API. Un onglet oublié (caché, ou sans
 * geste depuis 5 minutes, voir `dormancy.ts`) ne parle plus : sa connexion se ferme, ses
 * signalements s'arrêtent, et tout reprend au premier geste.
 */

import { Dormancy } from './dormancy';
import { PING, PONG } from './protocol';
import {
	ASSISTANT_VISIBLE_MS,
	FALLBACK_POLL_MS,
	MAX_LABEL,
	MAX_MENTIONS,
	MAX_MESSAGE_BODY,
	isJoinablePath,
	normalizeBody,
	type AssistantPresence,
	type PresencePerson,
	type SiteMemberRef,
	type SiteMessage,
	type SiteServerMessage
} from './site-protocol';

/** Battement de cœur : la salle y répond sans se réveiller. */
const PING_MS = 30_000;
const RECONNECT_MIN_MS = 1_000;
const RECONNECT_MAX_MS = 30_000;
/** Échecs d'affilée d'une connexion jamais ouverte, après lesquels on passe en différé. */
const LIVE_ATTEMPTS = 2;
/** Réponse de la salle à un message qui ne vient pas : on s'endort quand même après ce délai. */
const SAY_WAIT_MS = 10_000;
/** Codes de fermeture après lesquels on ne se reconnecte pas : session ou rôle perdus. */
const FINAL_CLOSE_CODES = new Set([4401, 4403, 4404]);

export type PresenceMode = 'loading' | 'live' | 'delayed' | 'off';

/** Comptes mentionnés dans un texte : `@Nom` de chaque membre, le plus long d'abord. */
export function findMentions(body: string, members: SiteMemberRef[], me: string): string[] {
	const text = body.toLocaleLowerCase();
	const found = members
		.filter((member) => member.userId !== me && member.name && text.includes(`@${member.name.toLocaleLowerCase()}`))
		.map((member) => member.userId);
	return [...new Set(found)].slice(0, MAX_MENTIONS);
}

/** Les assistants encore affichés à cet instant. */
export function visibleAssistants(assistants: AssistantPresence[], now: number): AssistantPresence[] {
	return assistants.filter((assistant) => now - new Date(assistant.at).getTime() < ASSISTANT_VISIBLE_MS);
}

function newClientId(): string {
	return crypto.randomUUID();
}

export class SitePresence {
	mode = $state<PresenceMode>('loading');
	you = $state('');
	clientId = newClientId();
	members = $state<SiteMemberRef[]>([]);
	people = $state<PresencePerson[]>([]);
	assistants = $state<AssistantPresence[]>([]);
	messages = $state<SiteMessage[]>([]);
	/** Messages qui me mentionnent et que je n'ai pas encore vus. */
	unread = $state(0);
	/** Dernière mention reçue pendant que l'onglet est ouvert, pour l'annonce. */
	mention = $state<SiteMessage | null>(null);
	sendError = $state<'rate' | 'invalid' | 'unavailable' | null>(null);

	private socket: WebSocket | null = null;
	private stopped = false;
	private retryMs = RECONNECT_MIN_MS;
	/** La salle a-t-elle déjà accepté une connexion ? Sinon, des échecs répétés mènent au différé. */
	private everOpened = false;
	private failedAttempts = 0;
	private timers = new Set<ReturnType<typeof setTimeout>>();
	private pingTimer: ReturnType<typeof setInterval> | null = null;
	private pollTimer: ReturnType<typeof setInterval> | null = null;
	private dormancy: Dormancy | null = null;
	/** Onglet endormi : connexion fermée et signalements arrêtés jusqu'au prochain geste. */
	private asleep = false;
	/** Début de l'attente d'une réponse à un message avant de s'endormir. */
	private sleepAskedAt: number | null = null;
	/** Écran de l'onglet, vide tant qu'il n'est pas connu : rien n'est signalé avant. */
	private path = '';
	/** Un message attend la réponse de la salle : seul un refus à ce moment-là le concerne. */
	private saying = false;
	private label = '';
	private idle = false;
	private panelOpen = false;
	private readonly cleanups: Array<() => void> = [];

	constructor(private readonly siteId: string) {}

	private get readKey(): string {
		return `lf-presence-read:${this.siteId}`;
	}

	private get api(): string {
		return `/api/sites/${encodeURIComponent(this.siteId)}/presence`;
	}

	async start(): Promise<void> {
		let response: Response;
		try {
			response = await fetch(this.api);
		} catch {
			// Réseau coupé : nouvel essai au prochain rythme de signalement.
			this.later(() => void this.start(), FALLBACK_POLL_MS);
			return;
		}
		if (this.stopped) return;
		if (!response.ok) {
			this.mode = 'off';
			return;
		}
		const info = (await response.json()) as { live: boolean; you: string; members: SiteMemberRef[] };
		if (this.stopped) return;
		this.you = info.you;
		this.members = info.members;
		this.listen();
		if (info.live) this.connect();
		else this.startPolling();
	}

	stop(): void {
		this.stopped = true;
		for (const timer of this.timers) clearTimeout(timer);
		this.timers.clear();
		this.clearLiveTimers();
		if (this.pollTimer) clearInterval(this.pollTimer);
		this.dormancy?.stop();
		this.dormancy = null;
		for (const cleanup of this.cleanups.splice(0)) cleanup();
		if (this.socket) {
			this.socket.close(1000, 'closed');
			this.socket = null;
		}
		if (this.mode === 'delayed') void this.signal(true);
	}

	/** L'onglet a changé d'écran. */
	where(path: string, label: string): void {
		if (!isJoinablePath(path, this.siteId)) return;
		this.path = path;
		this.label = label.trim().slice(0, MAX_LABEL);
		this.report();
	}

	/** Le panneau est ouvert : les mentions sont lues. */
	setPanelOpen(open: boolean): void {
		this.panelOpen = open;
		if (open) this.markRead();
	}

	say(text: string): boolean {
		const body = normalizeBody(text);
		this.sendError = null;
		if (!body || body.length > MAX_MESSAGE_BODY) {
			this.sendError = 'invalid';
			return false;
		}
		const mentions = findMentions(body, this.members, this.you);
		if (this.mode === 'live') {
			if (this.socket?.readyState !== WebSocket.OPEN) return false;
			this.saying = true;
			this.socket.send(JSON.stringify({ type: 'say', body, mentions }));
			return true;
		}
		if (this.mode !== 'delayed') return false;
		void fetch(`${this.api}/messages`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ body, mentions })
		})
			.then(async (response) => {
				if (!response.ok) {
					this.sendError = response.status === 429 ? 'rate' : response.status >= 500 ? 'unavailable' : 'invalid';
					return;
				}
				const { message } = (await response.json()) as { message: SiteMessage };
				this.receiveMessage(message);
			})
			.catch(() => {
				this.sendError = 'unavailable';
			});
		return true;
	}

	// ============================================
	// Temps réel
	// ============================================

	private connect(): void {
		if (this.stopped || this.socket || this.asleep) return;
		const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
		const socket = new WebSocket(`${protocol}//${location.host}${this.api}/live?client=${this.clientId}`);
		this.socket = socket;
		socket.addEventListener('open', () => {
			this.everOpened = true;
			this.mode = 'live';
			this.retryMs = RECONNECT_MIN_MS;
			this.report();
			this.pingTimer = setInterval(() => socket.readyState === WebSocket.OPEN && socket.send(PING), PING_MS);
		});
		socket.addEventListener('message', (event) => {
			if (typeof event.data !== 'string' || event.data === PONG) return;
			this.handle(JSON.parse(event.data) as SiteServerMessage);
		});
		socket.addEventListener('close', (event) => {
			this.clearLiveTimers();
			this.saying = false;
			if (this.socket === socket) this.socket = null;
			if (this.stopped || FINAL_CLOSE_CODES.has(event.code)) {
				if (!this.stopped) this.mode = 'off';
				return;
			}
			// Onglet endormi : la connexion reste fermée jusqu'à son retour.
			if (this.asleep) return;
			// Salle injoignable dès le départ : la présence passe par l'API, toutes les 30 secondes.
			if (!this.everOpened && ++this.failedAttempts >= LIVE_ATTEMPTS) {
				this.startPolling();
				return;
			}
			const wait = this.retryMs;
			this.retryMs = Math.min(RECONNECT_MAX_MS, this.retryMs * 2);
			this.later(() => this.connect(), wait);
		});
	}

	private clearLiveTimers(): void {
		if (this.pingTimer) clearInterval(this.pingTimer);
		this.pingTimer = null;
	}

	private handle(message: SiteServerMessage): void {
		switch (message.type) {
			case 'init':
				this.people = message.people;
				this.assistants = message.assistants;
				this.messages = message.messages;
				this.countUnread();
				break;
			case 'people':
				this.people = message.people;
				break;
			case 'assistants':
				this.assistants = message.assistants;
				break;
			case 'said':
				if (message.message.userId === this.you) this.saying = false;
				this.receiveMessage(message.message);
				break;
			case 'rejected':
				// Un refus hors d'un envoi (signalement d'écran) ne parle pas d'un message tapé.
				if (!this.saying) break;
				this.saying = false;
				this.sendError = message.reason;
				break;
		}
	}

	// ============================================
	// Différé (sans salle)
	// ============================================

	private startPolling(): void {
		this.mode = 'delayed';
		void this.signal(false);
		this.pollTimer = setInterval(() => {
			if (!this.asleep && document.visibilityState === 'visible') void this.signal(false);
		}, FALLBACK_POLL_MS);
	}

	private async signal(leave: boolean): Promise<void> {
		// Écran pas encore connu : la salle refuserait le signalement et la présence s'éteindrait.
		if (!this.path) return;
		let response: Response;
		try {
			response = await fetch(this.api, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				keepalive: leave,
				body: JSON.stringify({ client: this.clientId, path: this.path, label: this.label, idle: this.idle, ...(leave ? { leave: true } : {}) })
			});
		} catch {
			// Réseau coupé : la liste reste telle quelle jusqu'au prochain signalement.
			return;
		}
		if (leave || this.stopped) return;
		if (!response.ok) {
			this.mode = 'off';
			return;
		}
		const snapshot = (await response.json()) as { people: PresencePerson[]; assistants: AssistantPresence[]; messages: SiteMessage[] };
		this.people = snapshot.people;
		this.assistants = snapshot.assistants;
		const known = new Set(this.messages.map((message) => message.id));
		const fresh = snapshot.messages.filter((message) => !known.has(message.id));
		this.messages = snapshot.messages;
		if (fresh.length > 0 && known.size > 0) this.announce(fresh);
		this.countUnread();
	}

	// ============================================
	// Commun
	// ============================================

	/** Envoie où en est l'onglet, si la connexion le permet. */
	private report(): void {
		if (!this.path) return;
		if (this.mode === 'live' && this.socket?.readyState === WebSocket.OPEN) {
			this.socket.send(JSON.stringify({ type: 'where', path: this.path, label: this.label, idle: this.idle }));
		} else if (this.mode === 'delayed') {
			void this.signal(false);
		}
	}

	private receiveMessage(message: SiteMessage): void {
		if (this.messages.some((known) => known.id === message.id)) return;
		this.messages = [...this.messages, message].slice(-50);
		this.announce([message]);
	}

	private announce(messages: SiteMessage[]): void {
		const forMe = messages.filter((message) => message.userId !== this.you && message.mentions.includes(this.you));
		if (forMe.length === 0) return;
		this.mention = forMe[forMe.length - 1];
		if (this.panelOpen) this.markRead();
		else this.unread += forMe.length;
	}

	private countUnread(): void {
		if (this.panelOpen) {
			this.markRead();
			return;
		}
		const readAt = localStorage.getItem(this.readKey) ?? '';
		this.unread = this.messages.filter((message) => message.userId !== this.you && message.mentions.includes(this.you) && message.at > readAt).length;
	}

	private markRead(): void {
		this.unread = 0;
		const last = this.messages.at(-1);
		if (last) localStorage.setItem(this.readKey, last.at);
	}

	private setIdle(idle: boolean): void {
		if (this.idle === idle) return;
		this.idle = idle;
		this.report();
	}

	private listen(): void {
		// Caché ou sans geste depuis un moment, l'onglet est affiché « inactif » aux autres.
		const onInput = () => {
			if (document.visibilityState === 'visible') this.setIdle(false);
		};
		const onVisibility = () => this.setIdle(document.visibilityState === 'hidden');
		const onPageHide = () => {
			if (this.mode === 'delayed') void this.signal(true);
		};
		for (const name of ['pointerdown', 'keydown'] as const) window.addEventListener(name, onInput, { passive: true });
		document.addEventListener('visibilitychange', onVisibility);
		window.addEventListener('pagehide', onPageHide);
		this.dormancy = new Dormancy({ sleep: () => this.sleep(), wake: () => this.wake() });
		this.dormancy.start();
		this.cleanups.push(() => {
			for (const name of ['pointerdown', 'keydown'] as const) window.removeEventListener(name, onInput);
			document.removeEventListener('visibilitychange', onVisibility);
			window.removeEventListener('pagehide', onPageHide);
		});
	}

	/** L'onglet s'endort : la connexion se ferme une fois le message en cours accepté ou refusé. */
	private sleep(): void {
		this.asleep = true;
		// En différé, les autres le voient partir tout de suite plutôt qu'au bout de 75 secondes.
		if (this.mode === 'delayed') {
			void this.signal(true);
			return;
		}
		// Une connexion encore en cours d'ouverture se ferme aussi.
		if (!this.socket) return;
		if (this.saying && Date.now() - (this.sleepAskedAt ??= Date.now()) < SAY_WAIT_MS) {
			this.later(() => {
				if (this.asleep) this.sleep();
			}, 1_000);
			return;
		}
		this.sleepAskedAt = null;
		this.socket.close(1000, 'asleep');
	}

	/** L'onglet revient : connexion rouverte (la salle renvoie qui est là et les messages). */
	private wake(): void {
		this.asleep = false;
		this.sleepAskedAt = null;
		this.setIdle(document.visibilityState === 'hidden');
		if (this.mode === 'live' && !this.socket) this.connect();
		if (this.mode === 'delayed') void this.signal(false);
	}

	private later(run: () => void, delayMs: number): void {
		const timer = setTimeout(() => {
			this.timers.delete(timer);
			run();
		}, delayMs);
		this.timers.add(timer);
	}
}
