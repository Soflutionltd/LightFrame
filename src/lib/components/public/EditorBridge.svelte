<!--
  LIGHTFRAME — Pont entre la page publique affichée dans le cadre et l'éditeur.

  Côté cadre : reçoit les blocs en direct, dessine le survol et la sélection,
  la barre d'actions du bloc sélectionné et les repères de dépôt. Toute
  modification est renvoyée à l'éditeur, qui reste seul maître du contenu.
  Les blocs sont repérés par `data-lf-block` (enveloppes `display: contents`).
-->
<script lang="ts">
	import { ChevronUp, ChevronDown, Copy, Trash2, GripVertical } from '#lib/components/icons.js';
	import { widgetDefinitions } from '#lib/utils/widgets.js';
	import {
		DRAG_TYPES,
		isFrameMessage,
		type BlockAction,
		type DropPosition,
		type FrameMode,
		type FromFrameMessage,
		type PeerMark,
		type ToFrameMessage
	} from '#lib/utils/preview-protocol.js';
	import type { Block } from '#lib/types/index.js';

	let {
		blocks,
		onblocks
	}: {
		blocks: Block[];
		onblocks: (blocks: Block[]) => void;
	} = $props();

	type Box = { top: number; left: number; width: number; height: number };
	type DropTarget = { id: string | null; position: DropPosition; box: Box | null };

	let mode = $state<FrameMode>('edit');
	let selectedId = $state<string | null>(null);
	let hoveredId = $state<string | null>(null);
	let selectedBox = $state<Box | null>(null);
	let hoveredBox = $state<Box | null>(null);
	let peers = $state<PeerMark[]>([]);
	let peerBoxes = $state<{ mark: PeerMark; box: Box }[]>([]);
	let dropTarget = $state<DropTarget | null>(null);

	const CONTAINERS = new Set(widgetDefinitions.filter((w) => w.isContainer).map((w) => w.name));

	function post(message: FromFrameMessage) {
		window.parent.postMessage(message, location.origin);
	}

	function findLocation(list: Block[], id: string): { siblings: Block[]; index: number } | null {
		for (let i = 0; i < list.length; i++) {
			if (list[i].id === id) return { siblings: list, index: i };
			const found = list[i].children?.length ? findLocation(list[i].children!, id) : null;
			if (found) return found;
		}
		return null;
	}

	function findBlock(list: Block[], id: string): Block | null {
		const loc = findLocation(list, id);
		return loc ? loc.siblings[loc.index] : null;
	}

	let selectedBlock = $derived(selectedId ? findBlock(blocks, selectedId) : null);
	let selectedLocation = $derived(selectedId ? findLocation(blocks, selectedId) : null);

	function anchorOf(id: string): HTMLElement | null {
		return document.querySelector<HTMLElement>(`[data-lf-block="${CSS.escape(id)}"]`);
	}

	/** Boîte d'un bloc : l'enveloppe n'a pas de boîte, on mesure son contenu. */
	function measure(anchor: HTMLElement | null): Box | null {
		if (!anchor) return null;
		const range = document.createRange();
		range.selectNodeContents(anchor);
		const r = range.getBoundingClientRect();
		if (r.width === 0 && r.height === 0) return null;
		return { top: r.top, left: r.left, width: r.width, height: r.height };
	}

	function blockIdAt(target: EventTarget | null): string | null {
		const el = target instanceof Element ? target.closest<HTMLElement>('[data-lf-block]') : null;
		return el?.dataset.lfBlock ?? null;
	}

	function isBridgeUi(target: EventTarget | null): boolean {
		return target instanceof Element && Boolean(target.closest('.lfb-ui'));
	}

	/** Bouton du menu de l'en-tête : hors des blocs, il s'ouvre aussi pendant l'édition. */
	function isSiteControl(target: EventTarget | null): boolean {
		return target instanceof Element && Boolean(target.closest('[data-lf-burger]'));
	}

	// Messages de l'éditeur
	$effect(() => {
		function onMessage(e: MessageEvent) {
			if (e.origin !== location.origin || e.source !== window.parent) return;
			if (!isFrameMessage<ToFrameMessage>(e.data)) return;
			const msg = e.data;
			if (msg.type === 'lf:blocks') onblocks(msg.blocks);
			else if (msg.type === 'lf:selection') {
				selectedId = msg.selectedId;
				hoveredId = msg.hoveredId;
				mode = msg.mode;
				peers = msg.peers;
			}
		}
		window.addEventListener('message', onMessage);
		post({ type: 'lf:ready' });
		return () => window.removeEventListener('message', onMessage);
	});

	// Mesure continue : suit le défilement, les animations et les changements de contenu.
	$effect(() => {
		if (mode !== 'edit') {
			selectedBox = hoveredBox = null;
			peerBoxes = [];
			return;
		}
		let raf = 0;
		const tick = () => {
			selectedBox = selectedId ? measure(anchorOf(selectedId)) : null;
			hoveredBox = hoveredId && hoveredId !== selectedId ? measure(anchorOf(hoveredId)) : null;
			peerBoxes = peers.flatMap((mark) => {
				const box = measure(anchorOf(mark.blockId));
				return box ? [{ mark, box }] : [];
			});
			raf = requestAnimationFrame(tick);
		};
		tick();
		return () => cancelAnimationFrame(raf);
	});

	// Clic = sélection ; liens et formulaires neutralisés en mode édition.
	$effect(() => {
		if (mode !== 'edit') return;

		function onClick(e: MouseEvent) {
			if (isBridgeUi(e.target) || isSiteControl(e.target)) return;
			e.preventDefault();
			e.stopPropagation();
			post({ type: 'lf:select', id: blockIdAt(e.target) });
		}
		function onSubmit(e: Event) {
			e.preventDefault();
		}
		function onMove(e: MouseEvent) {
			if (isBridgeUi(e.target)) return;
			const id = blockIdAt(e.target);
			if (id !== hoveredId) {
				hoveredId = id;
				post({ type: 'lf:hover', id });
			}
		}
		function onLeave() {
			if (hoveredId === null) return;
			hoveredId = null;
			post({ type: 'lf:hover', id: null });
		}

		document.addEventListener('click', onClick, true);
		document.addEventListener('submit', onSubmit, true);
		document.addEventListener('mousemove', onMove, true);
		document.documentElement.addEventListener('mouseleave', onLeave);
		return () => {
			document.removeEventListener('click', onClick, true);
			document.removeEventListener('submit', onSubmit, true);
			document.removeEventListener('mousemove', onMove, true);
			document.documentElement.removeEventListener('mouseleave', onLeave);
		};
	});

	// Glisser-déposer : widgets venus du panneau de l'éditeur, ou bloc déplacé depuis sa poignée.
	$effect(() => {
		if (mode !== 'edit') return;

		function carriesBlockData(e: DragEvent): boolean {
			const types = e.dataTransfer?.types ?? [];
			return DRAG_TYPES.some((t) => types.includes(t));
		}

		function targetAt(e: DragEvent): DropTarget {
			const id = blockIdAt(e.target);
			const box = id ? measure(anchorOf(id)) : null;
			if (!id || !box) return { id: null, position: 'after', box: null };
			const ratio = (e.clientY - box.top) / Math.max(box.height, 1);
			const block = findBlock(blocks, id);
			if (block && CONTAINERS.has(block.component) && ratio > 0.25 && ratio < 0.75) {
				return { id, position: 'inside', box };
			}
			return { id, position: ratio < 0.5 ? 'before' : 'after', box };
		}

		function onDragOver(e: DragEvent) {
			if (!carriesBlockData(e)) return;
			e.preventDefault();
			if (e.dataTransfer) {
				const moving = e.dataTransfer.types.includes('application/x-lf-block');
				e.dataTransfer.dropEffect = moving ? 'move' : 'copy';
			}
			dropTarget = targetAt(e);
		}

		function onDrop(e: DragEvent) {
			if (!carriesBlockData(e) || !e.dataTransfer) return;
			e.preventDefault();
			e.stopPropagation();
			const target = targetAt(e);
			dropTarget = null;
			const payload = DRAG_TYPES.map((t) => e.dataTransfer!.getData(t)).find(Boolean);
			if (payload) {
				post({ type: 'lf:drop', payload, targetId: target.id, position: target.position });
			}
		}

		function onDragLeave(e: DragEvent) {
			if (!e.relatedTarget) dropTarget = null;
		}

		function onDragEnd() {
			dropTarget = null;
		}

		document.addEventListener('dragover', onDragOver, true);
		document.addEventListener('drop', onDrop, true);
		document.addEventListener('dragleave', onDragLeave, true);
		document.addEventListener('dragend', onDragEnd, true);
		return () => {
			document.removeEventListener('dragover', onDragOver, true);
			document.removeEventListener('drop', onDrop, true);
			document.removeEventListener('dragleave', onDragLeave, true);
			document.removeEventListener('dragend', onDragEnd, true);
		};
	});

	function act(action: BlockAction) {
		if (selectedId) post({ type: 'lf:action', action, id: selectedId });
	}

	function startBlockDrag(e: DragEvent) {
		if (!selectedId || !e.dataTransfer) return;
		const payload = JSON.stringify({ blockId: selectedId });
		e.dataTransfer.setData('text/plain', payload);
		e.dataTransfer.setData('application/x-lf-block', payload);
		e.dataTransfer.effectAllowed = 'move';
	}

	function boxStyle(box: Box): string {
		return `top:${box.top}px;left:${box.left}px;width:${box.width}px;height:${box.height}px`;
	}

	/** Barre au-dessus du bloc, ramenée dans l'écran si le bloc commence plus haut. */
	function toolbarStyle(box: Box): string {
		const top = Math.max(8, box.top - 38);
		const right = Math.max(8, window.innerWidth - (box.left + box.width));
		return `top:${top}px;right:${right}px`;
	}

	function dropLineStyle(target: DropTarget): string {
		if (!target.box) return `top:${document.documentElement.clientHeight - 3}px;left:0;width:100%`;
		const y = target.position === 'before' ? target.box.top : target.box.top + target.box.height;
		return `top:${y - 1.5}px;left:${target.box.left}px;width:${target.box.width}px`;
	}
</script>

{#if mode === 'edit'}
	{#each peerBoxes as { mark, box } (mark.blockId)}
		<div class="lfb-box lfb-peer" style="{boxStyle(box)};--lfb-peer:{mark.color}" aria-hidden="true">
			<span class="lfb-peer-name">{mark.name}</span>
		</div>
	{/each}

	{#if hoveredBox}
		<div class="lfb-box lfb-hover" style={boxStyle(hoveredBox)} aria-hidden="true"></div>
	{/if}

	{#if selectedBox}
		<div class="lfb-box lfb-selected" style={boxStyle(selectedBox)} aria-hidden="true"></div>
		<div class="lfb-ui lfb-toolbar" style={toolbarStyle(selectedBox)} role="toolbar" aria-label="Actions du bloc">
			<span
				class="lfb-grip"
				draggable="true"
				ondragstart={startBlockDrag}
				title="Glisser pour déplacer"
				role="button"
				tabindex="-1"
			>
				<GripVertical size={14} />
				<span class="lfb-name">{selectedBlock?.component ?? ''}</span>
			</span>
			<button
				type="button"
				title="Monter"
				aria-label="Monter"
				disabled={!selectedLocation || selectedLocation.index === 0}
				onclick={() => act('moveUp')}
			>
				<ChevronUp size={15} />
			</button>
			<button
				type="button"
				title="Descendre"
				aria-label="Descendre"
				disabled={!selectedLocation || selectedLocation.index >= selectedLocation.siblings.length - 1}
				onclick={() => act('moveDown')}
			>
				<ChevronDown size={15} />
			</button>
			<button type="button" title="Dupliquer" aria-label="Dupliquer" onclick={() => act('duplicate')}>
				<Copy size={14} />
			</button>
			<button
				type="button"
				class="lfb-danger"
				title="Supprimer"
				aria-label="Supprimer"
				onclick={() => act('delete')}
			>
				<Trash2 size={14} />
			</button>
		</div>
	{/if}

	{#if dropTarget}
		{#if dropTarget.position === 'inside' && dropTarget.box}
			<div class="lfb-box lfb-drop-inside" style={boxStyle(dropTarget.box)} aria-hidden="true"></div>
		{:else}
			<div class="lfb-drop-line" style={dropLineStyle(dropTarget)} aria-hidden="true"></div>
		{/if}
	{/if}
{/if}

<style>
	.lfb-box,
	.lfb-drop-line {
		position: fixed;
		z-index: 2147483000;
		pointer-events: none;
		box-sizing: border-box;
	}
	.lfb-hover {
		outline: 1.5px dashed rgba(255, 90, 31, 0.7);
		outline-offset: -1px;
	}
	.lfb-selected {
		outline: 2px solid #ff5a1f;
		outline-offset: -1px;
	}
	.lfb-peer {
		outline: 2px solid var(--lfb-peer);
		outline-offset: -1px;
	}
	.lfb-peer-name {
		position: absolute;
		top: 0;
		right: 0;
		max-width: 60%;
		padding: 2px 8px;
		overflow: hidden;
		border-radius: 0 0 0 6px;
		background: var(--lfb-peer);
		color: #fff;
		font: 600 11px/1.5 system-ui, sans-serif;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.lfb-drop-inside {
		background: rgba(255, 90, 31, 0.08);
		outline: 2px dashed #ff5a1f;
		outline-offset: -2px;
	}
	.lfb-drop-line {
		height: 3px;
		border-radius: 3px;
		background: #ff5a1f;
		box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.2);
	}

	.lfb-toolbar {
		position: fixed;
		z-index: 2147483001;
		display: flex;
		align-items: center;
		gap: 2px;
		padding: 3px;
		background: #111110;
		color: #f4f1ea;
		border-radius: 10px;
		box-shadow:
			0 1px 2px rgba(0, 0, 0, 0.2),
			0 8px 24px rgba(0, 0, 0, 0.25);
		font: 500 12px/1 ui-sans-serif, system-ui, -apple-system, sans-serif;
		letter-spacing: 0;
		text-transform: none;
	}
	.lfb-toolbar button,
	.lfb-grip {
		all: unset;
		box-sizing: border-box;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		height: 28px;
		min-width: 28px;
		padding: 0 6px;
		border-radius: 7px;
		color: inherit;
		cursor: pointer;
		transition: background 150ms ease-out, opacity 150ms ease-out;
	}
	.lfb-grip {
		cursor: grab;
		padding: 0 10px 0 6px;
	}
	.lfb-grip:active {
		cursor: grabbing;
	}
	.lfb-toolbar button:hover:not(:disabled),
	.lfb-grip:hover {
		background: rgba(244, 241, 234, 0.12);
	}
	.lfb-toolbar button:focus-visible {
		outline: 2px solid #ff5a1f;
	}
	.lfb-toolbar button:disabled {
		opacity: 0.35;
		cursor: default;
	}
	.lfb-toolbar .lfb-danger:hover {
		background: rgba(255, 90, 31, 0.25);
	}
	.lfb-name {
		max-width: 160px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	@media print {
		.lfb-box,
		.lfb-drop-line,
		.lfb-toolbar {
			display: none;
		}
	}
</style>
