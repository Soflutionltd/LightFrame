/**
 * LIGHTFRAME — Sommeil d'un onglet oublié : sa connexion temps réel se ferme, et se rouvre
 * dès qu'on y revient.
 *
 * Un onglet caché depuis `HIDDEN_SLEEP_MS`, ou visible mais sans clic, frappe, molette ni
 * mouvement depuis `IDLE_SLEEP_MS`, s'endort. Le moindre geste, ou son retour au premier plan,
 * le réveille. Ce qu'il faut faire avant de fermer (attendre les écritures en cours) et pour
 * rouvrir appartient à chaque connexion : `sleep` et `wake`.
 *
 * Pourquoi : un Durable Object ne coûte de la durée que s'il est réveillé, et chaque message
 * des autres réveille la salle pour le relayer à tous les onglets encore branchés
 * (developers.cloudflare.com/durable-objects/platform/pricing).
 */

/** Onglet visible sans aucune interaction depuis ce délai : il s'endort. */
export const IDLE_SLEEP_MS = 5 * 60 * 1000;
/** Onglet caché depuis ce délai : il s'endort. Un aller-retour rapide entre onglets ne coupe rien. */
export const HIDDEN_SLEEP_MS = 30_000;
/** Rythme de la vérification d'inactivité. */
const IDLE_CHECK_MS = 30_000;

/** Gestes qui comptent comme une présence devant l'onglet. */
const INPUT_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const;
/**
 * Messages de l'aperçu (iframe) nés d'un geste : survol, sélection, saisie, dépôt, action. Les
 * autres (`lf:device-page`…) suivent aussi les changements des autres personnes : ils ne
 * prouvent pas que quelqu'un est là.
 */
const GESTURE_MESSAGES = new Set(['lf:hover', 'lf:select', 'lf:drop', 'lf:action', 'lf:text-start', 'lf:text', 'lf:text-end']);

function isGestureMessage(data: unknown): boolean {
	return typeof data === 'object' && data !== null && GESTURE_MESSAGES.has(String((data as { type?: unknown }).type));
}

export interface DormancyHooks {
	/** L'onglet s'endort : fermer la connexion une fois les écritures en cours confirmées. */
	sleep(): void;
	/** L'onglet revient : rouvrir la connexion. */
	wake(): void;
}

export interface DormancyEnv {
	window: Pick<Window, 'addEventListener' | 'removeEventListener'> & { location: { origin: string } };
	document: Pick<Document, 'addEventListener' | 'removeEventListener' | 'visibilityState'>;
	now(): number;
}

const browserEnv = (): DormancyEnv => ({ window, document, now: () => Date.now() });

export class Dormancy {
	/** Vrai entre `sleep` et `wake`. */
	asleep = false;
	private lastInput = 0;
	private hiddenTimer: ReturnType<typeof setTimeout> | null = null;
	private idleTimer: ReturnType<typeof setInterval> | null = null;
	private readonly cleanups: Array<() => void> = [];

	constructor(
		private readonly hooks: DormancyHooks,
		private readonly env: DormancyEnv = browserEnv()
	) {}

	start(): void {
		this.stop();
		this.lastInput = this.env.now();
		const { window: win, document: doc } = this.env;
		const onInput = () => this.touch();
		// L'aperçu de l'éditeur est une iframe : ses gestes arrivent ici par messages.
		const onMessage = (event: MessageEvent) => {
			if (event.origin === win.location.origin && isGestureMessage(event.data)) this.touch();
		};
		const onVisibility = () => this.onVisibility();
		for (const name of INPUT_EVENTS) win.addEventListener(name, onInput, { passive: true });
		win.addEventListener('message', onMessage);
		doc.addEventListener('visibilitychange', onVisibility);
		this.cleanups.push(() => {
			for (const name of INPUT_EVENTS) win.removeEventListener(name, onInput);
			win.removeEventListener('message', onMessage);
			doc.removeEventListener('visibilitychange', onVisibility);
		});
		this.idleTimer = setInterval(() => {
			if (!this.asleep && this.env.now() - this.lastInput >= IDLE_SLEEP_MS) this.fallAsleep();
		}, IDLE_CHECK_MS);
		if (doc.visibilityState === 'hidden') this.onVisibility();
	}

	stop(): void {
		for (const cleanup of this.cleanups.splice(0)) cleanup();
		if (this.hiddenTimer) clearTimeout(this.hiddenTimer);
		if (this.idleTimer) clearInterval(this.idleTimer);
		this.hiddenTimer = this.idleTimer = null;
		this.asleep = false;
	}

	/** Quelqu'un est devant l'onglet (geste, ou changement fait dans la page). */
	touch(): void {
		this.lastInput = this.env.now();
		if (this.asleep && this.env.document.visibilityState === 'visible') {
			this.asleep = false;
			this.hooks.wake();
		}
	}

	private onVisibility(): void {
		if (this.env.document.visibilityState === 'hidden') {
			if (!this.asleep) this.hiddenTimer ??= setTimeout(() => this.fallAsleep(), HIDDEN_SLEEP_MS);
			return;
		}
		if (this.hiddenTimer) clearTimeout(this.hiddenTimer);
		this.hiddenTimer = null;
		this.touch();
	}

	private fallAsleep(): void {
		if (this.hiddenTimer) clearTimeout(this.hiddenTimer);
		this.hiddenTimer = null;
		if (this.asleep) return;
		this.asleep = true;
		this.hooks.sleep();
	}
}
