<!--
  LIGHTFRAME — Aperçu qui suit le brouillon en direct.

  Chargé seulement en aperçu, hors du cadre du constructeur. La page se branche en lecture
  seule sur la salle de sa page et rejoue chaque modification (constructeur ouvert ailleurs,
  assistant IA, API) sans recharger. Elle n'envoie rien d'autre que le battement de cœur.
-->
<script lang="ts">
	import { applyEdits, type RoomDoc } from '#lib/collab/ops.js';
	import { CLOSE_FORBIDDEN, CLOSE_GONE, CLOSE_UNAUTHORIZED, PING, PONG, type ServerMessage } from '#lib/collab/protocol.js';
	import { firstChangedBlockId } from '#lib/collab/changed-block.js';
	import { tick, untrack } from 'svelte';
	import type { Block } from '#lib/types/index.js';

	let {
		pageId,
		revision,
		previewToken = null,
		onblocks,
		onstatus,
		oncomments
	}: {
		pageId: string;
		/** Révision du brouillon rendu par le serveur : si la salle en a une autre, son contenu remplace. */
		revision: number;
		/** Jeton d'aperçu passé dans l'URL quand l'aperçu tourne dans un cadre sans cookie tiers. */
		previewToken?: string | null;
		onblocks: (blocks: Block[]) => void;
		onstatus: (connected: boolean) => void;
		/** Les commentaires de la page ont changé. */
		oncomments: () => void;
	} = $props();

	const PING_EVERY_MS = 20_000;
	const RETRY_MAX_MS = 15_000;
	/** Sans salle sur cette instance, la connexion échoue d'emblée : on n'insiste pas. */
	const MAX_FAILED_OPENS = 4;
	const FLASH_CLASS = 'lf-live-flash';
	const FLASH_MS = 1600;

	/** Amène à l'écran le bloc qui vient de changer et l'entoure un instant. */
	async function showChange(before: Block[], after: Block[]) {
		const blockId = firstChangedBlockId(before, after);
		if (!blockId) return;
		await tick();
		// L'ancre d'un bloc n'a pas de boîte (display: contents) : c'est son contenu qui se montre.
		const target = document.querySelector(`[data-lf-block="${CSS.escape(blockId)}"]`)?.firstElementChild;
		if (!(target instanceof HTMLElement)) return;
		const box = target.getBoundingClientRect();
		const offScreen = box.bottom < 0 || box.top > window.innerHeight;
		// Quelqu'un écrit (un commentaire) : la page ne bouge pas sous ses doigts.
		const typing = document.activeElement instanceof HTMLElement && document.activeElement.matches('input, textarea, [contenteditable="true"]');
		if (offScreen && !typing) {
			const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
			target.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' });
		}
		target.classList.remove(FLASH_CLASS);
		// Relu pour que l'animation reparte quand le même bloc change deux fois de suite.
		void target.offsetWidth;
		target.classList.add(FLASH_CLASS);
		setTimeout(() => target.classList.remove(FLASH_CLASS), FLASH_MS);
	}

	$effect(() => {
		const watchedPage = pageId;
		// Lue une fois : une révision qui change sur la même page ne doit pas couper la connexion.
		const renderedRevision = untrack(() => revision);
		let socket: WebSocket | null = null;
		let doc: RoomDoc | null = null;
		let epoch = '';
		let attempts = 0;
		let everOpened = false;
		/** Après une coupure, ce qui a été manqué est rattrapé par l'état complet de la salle. */
		let resumed = false;
		let stopped = false;
		let retryTimer: ReturnType<typeof setTimeout> | null = null;
		let pingTimer: ReturnType<typeof setInterval> | null = null;

		function receive(raw: string, from: WebSocket) {
			if (raw === PONG) return;
			let message: ServerMessage;
			try {
				message = JSON.parse(raw) as ServerMessage;
			} catch {
				return;
			}
			if (message.type === 'init') {
				doc = message.doc;
				epoch = message.epoch;
				// La salle est en avance sur le rendu du serveur : révision plus récente, ou saisie pas encore enregistrée.
				if (message.revision !== renderedRevision || message.n !== message.savedN || resumed) onblocks(doc.blocks);
				resumed = false;
				return;
			}
			if (message.type === 'comments') {
				oncomments();
				return;
			}
			if (message.type !== 'edits' || !doc) return;
			// La salle a relu la page en base : on repart de son état complet.
			if (message.epoch !== epoch) {
				from.close(1000, 'resync');
				return;
			}
			const next = applyEdits(doc, message.edits);
			if (next.blocks !== doc.blocks) {
				onblocks(next.blocks);
				void showChange(doc.blocks, next.blocks);
			}
			doc = next;
		}

		function open() {
			if (stopped) return;
			const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
			const query = previewToken ? `?lf-token=${encodeURIComponent(previewToken)}` : '';
			const current = new WebSocket(`${scheme}//${location.host}/api/pages/${encodeURIComponent(watchedPage)}/watch${query}`);
			socket = current;
			current.onopen = () => {
				attempts = 0;
				everOpened = true;
				onstatus(true);
				pingTimer = setInterval(() => {
					if (current.readyState === WebSocket.OPEN) current.send(PING);
				}, PING_EVERY_MS);
			};
			current.onmessage = (event) => {
				if (typeof event.data === 'string') receive(event.data, current);
			};
			current.onclose = (event) => {
				if (pingTimer) clearInterval(pingTimer);
				pingTimer = null;
				onstatus(false);
				if (stopped || socket !== current) return;
				const refused = event.code === CLOSE_FORBIDDEN || event.code === CLOSE_GONE;
				// Droit arrivé à son terme : on le redemande, et un refus compte comme une ouverture ratée.
				if (event.code === CLOSE_UNAUTHORIZED) {
					everOpened = false;
					attempts = 0;
				}
				resumed = true;
				attempts += 1;
				if (refused || (!everOpened && attempts >= MAX_FAILED_OPENS)) return;
				retryTimer = setTimeout(open, Math.min(RETRY_MAX_MS, 500 * 2 ** Math.min(attempts, 5)));
			};
		}

		open();
		return () => {
			stopped = true;
			if (retryTimer) clearTimeout(retryTimer);
			if (pingTimer) clearInterval(pingTimer);
			socket?.close(1000, 'left');
			onstatus(false);
		};
	});
</script>

<style>
	/* Bloc qui vient de changer : entouré un instant, sans déplacer la mise en page. */
	:global(.lf-live-flash) {
		outline: 2px solid #34d399;
		outline-offset: 4px;
		animation: lf-live-flash 1.6s ease-out forwards;
	}

	@keyframes lf-live-flash {
		0%,
		60% {
			outline-color: #34d399;
		}
		100% {
			outline-color: transparent;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		:global(.lf-live-flash) {
			animation: none;
		}
	}
</style>
