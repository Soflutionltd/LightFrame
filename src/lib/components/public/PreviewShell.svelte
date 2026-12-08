<!--
  LIGHTFRAME — Aperçu : barre du haut et cadre du site.

  Chargé seulement en aperçu. La barre (état du brouillon, taille d'écran, sortie) reste au-dessus
  du site, jamais posée dessus : le site s'affiche en dessous, dans un cadre à la largeur choisie.
  Un site s'adapte à la largeur de sa fenêtre, d'où le cadre ; la page y reste un aperçu complet
  (elle suit le brouillon, on y commente).
-->
<script lang="ts">
	import { goto } from '$app/navigation';
	import Desktop from 'phosphor-svelte/lib/DesktopIcon';
	import DeviceMobile from 'phosphor-svelte/lib/DeviceMobileIcon';
	import DeviceTablet from 'phosphor-svelte/lib/DeviceTabletIcon';
	import Undo from 'phosphor-svelte/lib/ArrowUUpLeftIcon';
	import Redo from 'phosphor-svelte/lib/ArrowUUpRightIcon';
	import { publicText } from '#lib/content-i18n/public-text.js';
	import { DEVICE_WIDTHS, type Device } from '#lib/types/index.js';
	import { DEVICE_FRAME_NAME, NARROW_FRAME_CLASS, PREVIEW_PARAM, type DeviceFrameMessage } from '#lib/utils/preview-protocol.js';

	let {
		src,
		lang,
		embedded = false
	}: {
		/** Adresse de la page à montrer, sur ce site. Lue une fois : le cadre navigue ensuite seul. */
		src: string;
		lang: string;
		/** Vrai quand `PreviewShell` tourne déjà dans un cadre hôte (ex. MCP App) : masque « Quitter ». */
		embedded?: boolean;
	} = $props();

	const CHOICES = [
		{ device: 'desktop', label: 'previewDesktop', Icon: Desktop },
		{ device: 'tablet', label: 'previewTablet', Icon: DeviceTablet },
		{ device: 'mobile', label: 'previewPhone', Icon: DeviceMobile }
	] as const;
	/** Hauteur d'écran de l'appareil, plafond du cadre. */
	const DEVICE_HEIGHTS: Record<Exclude<Device, 'desktop'>, number> = { tablet: 1024, mobile: 812 };
	const GAP = 20;

	/** Taille forcée par un clic, jusqu'au prochain redimensionnement de la fenêtre ; `null` : la taille suit la fenêtre. */
	let picked = $state<Device | null>(null);
	let live = $state(false);
	let stageWidth = $state(0);
	let stageHeight = $state(0);
	let frame = $state<HTMLIFrameElement | null>(null);

	/** Page montrée dans le cadre, telle qu'elle se décrit. Les commandes n'existent que pour un membre du site. */
	let shown = $state<{ pageId: string; editable: boolean } | null>(null);
	/**
	 * États du brouillon vus depuis l'ouverture de l'aperçu, en JSON, tels que le site les stocke :
	 * `past` avant l'état en cours (`current`), `future` après, quand on est revenu en arrière.
	 * Annuler et rétablir réécrivent le brouillon à l'un de ces états, exactement. Rien n'est retenu
	 * d'une ouverture à l'autre.
	 */
	let past = $state<string[]>([]);
	let future = $state<string[]>([]);
	let current = $state<string | null>(null);
	/** Ce que voient les visiteurs, en JSON ; `null` : la page n'est pas en ligne. */
	let online = $state<string | null>(null);
	let busy = $state(false);
	let notice = $state<{ text: string; failed: boolean } | null>(null);
	/** État que nous sommes en train d'écrire : le voir arriver n'est pas une modification de plus. */
	let written: string | null = null;
	let noticeTimer: ReturnType<typeof setTimeout> | null = null;
	let readTimer: ReturnType<typeof setTimeout> | null = null;

	const MAX_STEPS = 50;
	/** Une rafale de changements (frappe, série d'écritures) fait un seul cran. */
	const READ_AFTER_MS = 600;
	/** Prolonge le cookie / jeton d'aperçu partagé sans quitter le cadre. */
	const PREVIEW_RENEW_MS = 5 * 60 * 1000;

	let canUndo = $derived(current !== null && !busy && past.length > 0);
	let canRedo = $derived(current !== null && !busy && future.length > 0);
	let canPublish = $derived(current !== null && !busy && current !== online);

	type StoredPage = { status?: string; revision?: number; content?: { blocks?: unknown[] } | null; published_content?: { blocks?: unknown[] } | null };
	const blocksJson = (content: StoredPage['content']) => JSON.stringify(content?.blocks ?? []);

	function say(text: string, failed = false) {
		if (noticeTimer) clearTimeout(noticeTimer);
		notice = { text, failed };
		noticeTimer = setTimeout(() => (notice = null), 4000);
	}

	/** Refus de rôle, dit comme tel ; tout autre échec (réseau, session finie, brouillon changé entre-temps) invite à recharger. */
	class CommandRefused extends Error {}

	async function call(pageId: string, method: 'GET' | 'PUT' | 'POST', path: string, body?: Record<string, unknown>): Promise<{ page: StoredPage }> {
		const response = await fetch(`/api/pages/${encodeURIComponent(pageId)}${path}`, {
			method,
			headers: body ? { 'content-type': 'application/json' } : undefined,
			body: body ? JSON.stringify(body) : undefined
		});
		if (response.status === 403) throw new CommandRefused();
		if (!response.ok) throw new Error(`${method} ${path} ${response.status}`);
		return (await response.json()) as { page: StoredPage };
	}

	function forget() {
		past = [];
		future = [];
		current = null;
		online = null;
		written = null;
	}

	/**
	 * Relit le brouillon et la version en ligne tels que le site les stocke. Un brouillon différent
	 * de l'état en cours, que nous n'avons pas écrit, est un cran de plus dans l'historique.
	 */
	async function read(pageId: string) {
		let page: StoredPage;
		try {
			({ page } = await call(pageId, 'GET', '?flush=1'));
		} catch (cause) {
			if (shown?.pageId !== pageId) return;
			// Membre sans le rôle pour écrire : pas de commandes, et rien à signaler.
			forget();
			if (!(cause instanceof CommandRefused)) say(publicText(lang, 'previewActionFailed'), true);
			return;
		}
		if (shown?.pageId !== pageId || !shown.editable) return;
		const json = blocksJson(page.content);
		online = page.status === 'published' ? blocksJson(page.published_content) : null;
		if (current !== null && json !== current && json !== written) {
			past.push(current);
			if (past.length > MAX_STEPS) past.shift();
			future = [];
		}
		current = json;
	}

	/** Une commande à la fois, sur la page montrée au moment du clic ; son échec se dit sous la barre. */
	async function run(action: (pageId: string) => Promise<void>) {
		if (busy || !shown?.editable) return;
		busy = true;
		try {
			await action(shown.pageId);
		} catch (cause) {
			say(publicText(lang, cause instanceof CommandRefused ? 'previewForbidden' : 'previewActionFailed'), true);
		} finally {
			busy = false;
		}
	}

	/**
	 * Réécrit le brouillon à un état retenu, et rend l'état tel que le site l'a enregistré. Refusé
	 * si quelqu'un a écrit entre la lecture et l'écriture : rien n'est écrasé.
	 */
	async function writeDraft(pageId: string, json: string): Promise<string> {
		// Posé avant d'écrire : avec le direct, le cadre peut montrer le changement avant la réponse.
		written = json;
		try {
			const { page } = await call(pageId, 'GET', '?flush=1');
			const saved = await call(pageId, 'PUT', '', { content: { ...(page.content ?? {}), blocks: JSON.parse(json) as unknown }, expected_revision: page.revision ?? 0 });
			const stored = blocksJson(saved.page.content);
			written = stored;
			return stored;
		} catch (cause) {
			written = null;
			throw cause;
		}
	}

	/** Va à l'état du haut de `from` ; l'état quitté passe en haut de `to`. */
	async function step(pageId: string, from: string[], to: string[]) {
		const target = from.at(-1);
		const leaving = current;
		if (target === undefined || leaving === null) return;
		const stored = await writeDraft(pageId, target);
		// Le cadre a changé de page pendant l'écriture : ces piles ne sont plus celles de cette page.
		if (shown?.pageId !== pageId) return;
		from.pop();
		to.push(leaving);
		current = stored;
		// Sans le direct, le cadre ne voit pas le changement arriver : il se recharge.
		if (!live) frame?.contentWindow?.location.reload();
	}

	const undo = () => run((pageId) => step(pageId, past, future));
	const redo = () => run((pageId) => step(pageId, future, past));

	const publish = () =>
		run(async (pageId) => {
			if (!confirm(publicText(lang, 'previewPublishConfirm'))) return;
			const { page } = await call(pageId, 'POST', '/publish', {});
			if (shown?.pageId !== pageId) return;
			online = blocksJson(page.published_content);
			say(publicText(lang, 'previewPublished'));
		});

	/** Sortie de l'aperçu : la page montrée, telle que la voient les visiteurs. La fenêtre suit déjà l'adresse du cadre. */
	function exitPreview() {
		const target = new URL(location.href);
		target.searchParams.set(PREVIEW_PARAM, '0');
		location.assign(target.href);
	}

	/** La page du cadre se décrit, à chaque navigation et à chaque changement de son brouillon. */
	function describe(message: Extract<DeviceFrameMessage, { type: 'lf:device-page' }>) {
		if (shown?.pageId !== message.pageId || shown.editable !== message.editable) forget();
		shown = { pageId: message.pageId, editable: message.editable };
		if (readTimer) clearTimeout(readTimer);
		if (!message.editable) return;
		const pageId = message.pageId;
		readTimer = setTimeout(() => void read(pageId), current === null ? 0 : READ_AFTER_MS);
	}

	/** Largeurs à partir desquelles la fenêtre est celle d'une tablette, puis d'un ordinateur. */
	const TABLET_FROM = 768;
	const DESKTOP_FROM = 1024;

	/** Taille que la fenêtre a d'elle-même : le site s'y adapte déjà, sans rien simuler. */
	let natural = $derived<Device>(stageWidth >= DESKTOP_FROM || stageWidth === 0 ? 'desktop' : stageWidth >= TABLET_FROM ? 'tablet' : 'mobile');
	let device = $derived(picked ?? natural);
	/** Une autre taille que celle de la fenêtre : elle se simule dans un cadre à sa largeur. */
	let simulated = $derived(device !== natural);

	/** Redimensionner la fenêtre rend la main : la taille la suit de nouveau. */
	let seenWidth = 0;
	$effect(() => {
		if (seenWidth !== 0 && stageWidth !== seenWidth) picked = null;
		seenWidth = stageWidth;
	});

	/** Sans simulation, le cadre prend toute la place. Sinon la taille de l'appareil, réduite si la fenêtre est plus étroite. */
	let box = $derived.by(() => {
		if (!simulated) return { width: stageWidth, height: stageHeight, scale: 1 };
		const width = DEVICE_WIDTHS[device];
		const scale = stageWidth ? Math.min(1, (stageWidth - GAP * 2) / width) : 1;
		// Un écran d'ordinateur n'a pas de hauteur à respecter : il prend celle qui reste.
		const tallest = device === 'desktop' ? Infinity : DEVICE_HEIGHTS[device];
		const room = stageHeight ? (stageHeight - GAP * 2) / scale : 800;
		return { width, height: Math.max(320, Math.min(tallest, room)), scale };
	});

	let stateText = $derived(`${publicText(lang, 'previewBadge')}${live ? ` · ${publicText(lang, 'previewLive')}` : ''}`);

	/** Libellé lu et infobulle : « Mobile (375 px) », la largeur simulée quand la fenêtre n'a pas cette taille. */
	function labelOf(choice: (typeof CHOICES)[number]): string {
		const name = publicText(lang, choice.label);
		return `${name} (${DEVICE_WIDTHS[choice.device]} px)`;
	}

	/** Sur une largeur simulée, la barre de défilement mangerait une partie de l'écran de l'appareil. */
	function markNarrow() {
		frame?.contentDocument?.documentElement.classList.toggle(NARROW_FRAME_CLASS, simulated);
	}

	$effect(() => {
		void simulated;
		markNarrow();
	});

	$effect(() => {
		if (embedded) return;
		function renewSession() {
			void fetch('/lf-preview/renew', { credentials: 'include' }).catch(() => {});
		}
		renewSession();
		const renewTimer = setInterval(renewSession, PREVIEW_RENEW_MS);
		return () => clearInterval(renewTimer);
	});

	$effect(() => {
		function receive(event: MessageEvent) {
			if (event.origin !== location.origin || event.source !== frame?.contentWindow) return;
			const message = event.data as DeviceFrameMessage | null;
			if (message?.type === 'lf:device-live') live = Boolean(message.connected);
			if (message?.type === 'lf:device-page') {
				describe(message);
				void showPage(message.href, message.title);
			}
		}
		window.addEventListener('message', receive);
		// La page derrière le cadre ne défile pas : seul le site du cadre se parcourt.
		const root = document.documentElement;
		const overflow = root.style.overflow;
		root.style.overflow = 'hidden';
		return () => {
			window.removeEventListener('message', receive);
			root.style.overflow = overflow;
			if (noticeTimer) clearTimeout(noticeTimer);
			if (readTimer) clearTimeout(readTimer);
		};
	});

	/**
	 * La fenêtre suit la navigation du cadre : son adresse et son titre restent ceux de la page
	 * montrée, pour qu'un rechargement y revienne. L'adresse change sans rien recharger.
	 */
	async function showPage(href: string, title: string) {
		const target = new URL(href, location.href);
		if (target.origin !== location.origin) return;
		if (title) document.title = title;
		if (target.href !== location.href) await goto(target, { replace: true, shallow: true, state: {} });
	}
</script>

<div class="lf-preview-shell">
	<header class="lf-preview-bar">
		<!-- Un point pour tout état : vert quand le brouillon est suivi en direct. Le texte reste lu et en infobulle. -->
		<div class="lf-preview-side">
			<p class="lf-preview-state" role="status" title={stateText}>
				<span class="lf-preview-dot" class:lf-preview-live={live} aria-hidden="true"></span>
				<span class="lf-preview-text">{stateText}</span>
			</p>
			{#if shown?.editable}
				<button type="button" class="lf-preview-tool" disabled={!canUndo} aria-label={publicText(lang, 'previewUndo')} title={publicText(lang, 'previewUndo')} onclick={undo}>
					<Undo size={18} aria-hidden="true" />
				</button>
				<button type="button" class="lf-preview-tool" disabled={!canRedo} aria-label={publicText(lang, 'previewRedo')} title={publicText(lang, 'previewRedo')} onclick={redo}>
					<Redo size={18} aria-hidden="true" />
				</button>
			{/if}
		</div>

		<div class="lf-device-toggle" role="group" aria-label={publicText(lang, 'previewDevices')}>
			{#each CHOICES as choice (choice.device)}
				<button
					type="button"
					class:lf-device-on={device === choice.device}
					aria-pressed={device === choice.device}
					aria-label={labelOf(choice)}
					title={labelOf(choice)}
					onclick={() => (picked = choice.device)}
				>
					<choice.Icon size={18} aria-hidden="true" />
				</button>
			{/each}
		</div>

		<div class="lf-preview-side lf-preview-end">
			{#if shown?.editable}
				<button type="button" class="lf-preview-publish" disabled={!canPublish} onclick={publish}>{publicText(lang, 'previewPublish')}</button>
			{/if}
			{#if !embedded}
				<button type="button" class="lf-preview-exit" onclick={exitPreview}>{publicText(lang, 'previewExit')}</button>
			{/if}
		</div>
		<!-- Réponse d'une commande, quelques secondes, sous la barre : lisible quelle que soit la largeur. -->
		<div class="lf-preview-notices">
			<p class="lf-preview-notice" class:lf-preview-shown={notice !== null && !notice.failed} role="status">{notice && !notice.failed ? notice.text : ''}</p>
			<p class="lf-preview-notice lf-preview-failed" class:lf-preview-shown={notice?.failed} role="alert">{notice?.failed ? notice.text : ''}</p>
		</div>
	</header>

	<div class="lf-preview-stage" class:lf-preview-device={simulated} bind:clientWidth={stageWidth} bind:clientHeight={stageHeight}>
		<div class="lf-preview-frame" style:width="{box.width * box.scale}px" style:height="{box.height * box.scale}px">
			<iframe
				bind:this={frame}
				name={DEVICE_FRAME_NAME}
				title={labelOf(CHOICES.find((choice) => choice.device === device) ?? CHOICES[0])}
				{src}
				style:width="{box.width}px"
				style:height="{box.height}px"
				style:transform="scale({box.scale})"
				onload={markNarrow}
			></iframe>
		</div>
	</div>
</div>

<style>
	.lf-preview-shell {
		position: fixed;
		inset: 0;
		z-index: 2147483000;
		display: grid;
		grid-template-rows: auto minmax(0, 1fr);
		background: #e8e6e1;
		font: 500 13px/1 ui-sans-serif, system-ui, sans-serif;
	}

	.lf-preview-bar {
		position: relative;
		z-index: 1;
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
		align-items: center;
		gap: 12px;
		height: 48px;
		padding: 0 12px 0 16px;
		background: #111110;
		color: #f4f1ea;
	}

	.lf-preview-side {
		display: flex;
		align-items: center;
		gap: 2px;
		min-width: 0;
	}

	.lf-preview-end {
		justify-content: flex-end;
		gap: 8px;
	}

	.lf-preview-notices {
		position: absolute;
		top: calc(100% + 8px);
		right: 12px;
		display: grid;
		max-width: calc(100vw - 24px);
		pointer-events: none;
	}

	.lf-preview-notice {
		grid-area: 1 / 1;
		justify-self: end;
		margin: 0;
		padding: 10px 14px;
		border-radius: 10px;
		background: #111110;
		color: #f4f1ea;
		font: inherit;
		line-height: 1.35;
		box-shadow: 0 8px 28px rgba(0, 0, 0, 0.22);
		opacity: 0;
		pointer-events: none;
		transition: opacity 150ms ease-out;
	}

	.lf-preview-shown {
		opacity: 1;
	}

	.lf-preview-failed {
		background: #7a1f12;
	}

	.lf-preview-publish {
		width: auto;
		height: 32px;
		padding: 0 16px;
		background: #f4f1ea;
		color: #111110;
		font: inherit;
		font-weight: 600;
	}

	.lf-preview-publish:hover:not(:disabled) {
		background: #fff;
		color: #111110;
	}

	.lf-preview-exit {
		width: auto;
		padding: 0 12px;
		color: rgba(244, 241, 234, 0.7);
		font: inherit;
		white-space: nowrap;
	}

	button:disabled {
		opacity: 0.35;
		cursor: default;
	}

	button:disabled:hover {
		background: transparent;
		color: rgba(244, 241, 234, 0.7);
	}

	.lf-preview-publish:disabled,
	.lf-preview-publish:disabled:hover {
		background: rgba(244, 241, 234, 0.18);
		color: #f4f1ea;
	}

	.lf-preview-state {
		display: flex;
		align-items: center;
		/* Zone de survol plus large que le point, pour lire l'infobulle. */
		padding: 12px 10px 12px 4px;
		margin: 0;
	}

	/* Jamais affiché : la barre garde sa place pour les outils. */
	.lf-preview-text {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}

	.lf-preview-dot {
		flex: none;
		width: 7px;
		height: 7px;
		border-radius: 50%;
		background: #ff5a1f;
		box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.25);
	}

	/* Branché sur le brouillon : les modifications arrivent sans recharger. */
	.lf-preview-live {
		background: #34d399;
		box-shadow: 0 0 0 3px rgba(52, 211, 153, 0.25);
	}

	.lf-device-toggle {
		display: inline-flex;
		gap: 2px;
		padding: 3px;
		border-radius: 999px;
		background: rgba(244, 241, 234, 0.08);
	}

	button {
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 40px;
		height: 30px;
		padding: 0;
		border: none;
		border-radius: 999px;
		background: transparent;
		color: rgba(244, 241, 234, 0.7);
		cursor: pointer;
		transition:
			background 150ms ease-out,
			color 150ms ease-out;
	}

	/* Zone de toucher de 44 px de haut, sans grossir la barre. */
	button::after {
		content: '';
		position: absolute;
		inset: -7px -2px;
	}

	button:hover {
		color: #f4f1ea;
		background: rgba(244, 241, 234, 0.14);
	}

	button:focus-visible {
		outline: 2px solid #f4f1ea;
		outline-offset: 2px;
	}

	.lf-device-on,
	.lf-device-on:hover {
		background: #f4f1ea;
		color: #111110;
	}

	.lf-preview-stage {
		display: flex;
		justify-content: center;
		align-items: flex-start;
		min-height: 0;
		overflow: hidden;
	}

	.lf-preview-device {
		padding: 20px;
	}

	.lf-preview-frame {
		flex: none;
		overflow: hidden;
		background: #fff;
	}

	.lf-preview-device .lf-preview-frame {
		border-radius: 18px;
		box-shadow:
			0 0 0 1px rgba(17, 17, 16, 0.12),
			0 1px 2px rgba(17, 17, 16, 0.06),
			0 18px 48px rgba(17, 17, 16, 0.16);
	}

	iframe {
		display: block;
		border: 0;
		transform-origin: top left;
	}

	@media print {
		.lf-preview-shell {
			display: none;
		}
	}
</style>
