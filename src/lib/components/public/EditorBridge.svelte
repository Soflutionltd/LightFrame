<!--
  LIGHTFRAME — Pont entre la page publique affichée dans le cadre et l'éditeur.

  Côté cadre : reçoit les blocs en direct, dessine le survol et la sélection,
  la barre d'actions du bloc sélectionné et les repères de dépôt. Toute
  modification est renvoyée à l'éditeur, qui reste seul maître du contenu.
  Les blocs sont repérés par `data-lf-block` (enveloppes `display: contents`).

  Un clic sur un texte marqué `data-lf-text` le rend modifiable sur place (inline-text.ts) ;
  un paragraphe mis en forme reçoit une barre de mise en forme au-dessus de la sélection.
  Pendant l'édition, le bloc reste tel qu'il était à l'écran : les blocs reçus de l'éditeur
  gardent sa version gelée, puis le dernier état reçu est appliqué à la fin.
-->
<script lang="ts">
	import {
		ChevronUp,
		ChevronDown,
		Copy,
		Trash2,
		GripVertical,
		Bold,
		Italic,
		Underline,
		Strikethrough,
		Link,
		Unlink,
		ListBullets,
		ListOrdered,
		RemoveFormatting
	} from '#lib/components/icons.js';
	import { m } from '#lib/paraglide/messages.js';
	import { safeLinkHref } from '#lib/utils/rich-text.js';
	import { widgetDefinitions } from '#lib/utils/widgets.js';
	import { startInlineEdit, type InlineSession } from '#lib/components/public/inline-text.js';
	import {
		DRAG_TYPES,
		RICH_ATTR,
		TEXT_ATTR,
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
	/** Texte en cours d'édition sur place. */
	let session = $state.raw<InlineSession | null>(null);
	/** Bloc tel qu'à l'écran au début de l'édition, et derniers blocs reçus pendant celle-ci. */
	let frozen: Block | null = null;
	let pendingBlocks: Block[] | null = null;
	/** Relu à chaque transaction du texte enrichi : la barre suit la sélection et les marques. */
	let richTick = $state(0);
	let linkOpen = $state(false);
	let linkValue = $state('');
	let linkInvalid = $state(false);
	let linkInput = $state<HTMLInputElement>();

	$effect(() => {
		if (linkOpen) linkInput?.focus();
	});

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

	/** Blocs reçus, avec le bloc en cours d'édition remplacé par sa version gelée. */
	function withFrozen(list: Block[], block: Block): Block[] {
		return list.map((item) =>
			item.id === block.id ? block : item.children?.length ? { ...item, children: withFrozen(item.children, block) } : item
		);
	}

	/** Texte modifiable sous le clic : il appartient au bloc le plus proche et n'est pas lié à une donnée. */
	function editableTextAt(target: EventTarget | null): { element: HTMLElement; block: Block; prop: string } | null {
		const element = target instanceof Element ? target.closest<HTMLElement>(`[${TEXT_ATTR}]`) : null;
		if (!element) return null;
		const id = blockIdAt(element);
		const blockId = blockIdAt(target);
		if (!id || id !== blockId) return null;
		const block = findBlock(blocks, id);
		const prop = element.getAttribute(TEXT_ATTR);
		if (!block || !prop) return null;
		if (block.bindings?.[prop]) return null;
		// Valeur propre à la tablette ou au mobile : elle se règle dans le panneau, pour ne pas écrire la mauvaise.
		const variants = [block.responsive?.tablet?.props, block.responsive?.mobile?.props];
		if (variants.some((variant) => variant && prop in variant)) return null;
		return { element, block, prop };
	}

	async function beginText(found: { element: HTMLElement; block: Block; prop: string }, point: { x: number; y: number }) {
		const { element, block, prop } = found;
		frozen = block;
		pendingBlocks = null;
		post({ type: 'lf:text-start', id: block.id });
		let started: InlineSession;
		try {
			started = await startInlineEdit(
			{
				element,
				blockId: block.id,
				prop,
				rich: element.hasAttribute(RICH_ATTR),
				multiline: element.hasAttribute('data-lf-multiline')
			},
			block.props,
			point,
			{
				onchange: (props) => post({ type: 'lf:text', id: block.id, props }),
				onend: () => {
					post({ type: 'lf:text-end', id: block.id });
					session = null;
					frozen = null;
					linkOpen = false;
					const latest = pendingBlocks;
					pendingBlocks = null;
					if (latest) onblocks(latest);
				},
				onstate: () => (richTick += 1)
			},
			isBridgeUi
			);
		} catch (error) {
			// Éditeur de texte introuvable (réseau coupé) : le cadre reste utilisable, le panneau aussi.
			console.error(error);
			post({ type: 'lf:text-end', id: block.id });
			frozen = null;
			const latest = pendingBlocks;
			pendingBlocks = null;
			if (latest) onblocks(latest);
			return;
		}
		// Passé en aperçu pendant le chargement : l'édition se termine aussitôt.
		if (mode !== 'edit') started.finish(true);
		else if (frozen === block) session = started;
	}

	// Barre de mise en forme du paragraphe en cours d'édition.
	let rich = $derived.by(() => {
		void richTick;
		const editor = session?.editor;
		if (!editor || editor.isDestroyed) return null;
		const { from, to } = editor.state.selection;
		const start = editor.view.coordsAtPos(from);
		const end = editor.view.coordsAtPos(to);
		return {
			editor,
			top: Math.min(start.top, end.top),
			left: (start.left + end.right) / 2,
			bold: editor.isActive('bold'),
			italic: editor.isActive('italic'),
			underline: editor.isActive('underline'),
			strike: editor.isActive('strike'),
			link: editor.isActive('link'),
			bullets: editor.isActive('bulletList'),
			numbers: editor.isActive('orderedList')
		};
	});

	function formatStyle(top: number, left: number): string {
		const x = Math.min(Math.max(left, 170), window.innerWidth - 170);
		return `top:${Math.max(8, top - 46)}px;left:${x}px`;
	}

	function openLink() {
		const editor = session?.editor;
		if (!editor) return;
		const href = editor.getAttributes('link').href;
		linkValue = typeof href === 'string' ? href : '';
		linkInvalid = false;
		linkOpen = true;
	}

	function applyLink(e: SubmitEvent) {
		e.preventDefault();
		e.stopPropagation();
		const editor = session?.editor;
		if (!editor) return;
		const href = safeLinkHref(linkValue);
		if (!href) {
			linkInvalid = true;
			return;
		}
		// Fermé d'abord : le champ retiré garde le focus jusqu'à ce que Tiptap le reprenne.
		linkOpen = false;
		editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
	}

	function closeLink(focusText: boolean) {
		linkOpen = false;
		if (focusText) session?.editor?.commands.focus();
	}

	/** Le champ du lien perd le focus vers la page : l'édition se termine comme pour un clic ailleurs. */
	function onLinkBlur(e: FocusEvent) {
		const current = session;
		// Champ fermé (lien appliqué ou Échap) : le focus retourne au texte, l'édition continue.
		if (!current || !linkOpen || isBridgeUi(e.relatedTarget)) return;
		if (e.relatedTarget instanceof Node && current.target.element.contains(e.relatedTarget)) return;
		current.finish(true);
	}

	function keepFocus(e: MouseEvent) {
		e.preventDefault();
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
			if (msg.type === 'lf:blocks') {
				if (frozen) {
					pendingBlocks = msg.blocks;
					onblocks(withFrozen(msg.blocks, frozen));
				} else onblocks(msg.blocks);
			} else if (msg.type === 'lf:selection') {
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

	// La barre de mise en forme suit le texte quand la page défile ou change de taille.
	$effect(() => {
		const follow = () => {
			if (session?.editor) richTick += 1;
		};
		window.addEventListener('scroll', follow, true);
		window.addEventListener('resize', follow);
		return () => {
			window.removeEventListener('scroll', follow, true);
			window.removeEventListener('resize', follow);
		};
	});

	// Clic = sélection ; liens et formulaires neutralisés en mode édition.
	$effect(() => {
		if (mode !== 'edit') {
			session?.finish(true);
			return;
		}

		function onClick(e: MouseEvent) {
			if (isBridgeUi(e.target) || isSiteControl(e.target)) return;
			e.preventDefault();
			e.stopPropagation();
			// Clic dans le texte en cours d'édition : le curseur s'y place, rien d'autre.
			if (session && e.target instanceof Node && session.target.element.contains(e.target)) return;
			if (frozen) return;
			post({ type: 'lf:select', id: blockIdAt(e.target) });
			const text = editableTextAt(e.target);
			if (text) void beginText(text, { x: e.clientX, y: e.clientY });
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
	{/if}

	{#if rich}
		<div
			class="lfb-ui lfb-toolbar lfb-format"
			style={formatStyle(rich?.top ?? 0, rich?.left ?? 0)}
			role="toolbar"
			aria-label={m.rte_toolbar()}
		>
			{#if linkOpen}
				<form class="lfb-link" onsubmit={applyLink}>
					<input
						type="text"
						bind:this={linkInput}
						bind:value={linkValue}
						placeholder={m.rte_link_placeholder()}
						aria-label={m.rte_link_label()}
						aria-invalid={linkInvalid}
						onblur={onLinkBlur}
						oninput={() => (linkInvalid = false)}
						onkeydown={(e) => {
							if (e.key === 'Escape') {
								e.preventDefault();
								closeLink(true);
							}
						}}
					/>
					<button type="submit">{m.rte_apply()}</button>
					{#if linkInvalid}
						<span class="lfb-link-error" role="alert">{m.rte_link_invalid()}</span>
					{/if}
				</form>
			{:else}
				<button type="button" title={m.rte_bold()} aria-label={m.rte_bold()} aria-pressed={rich?.bold ?? false} onmousedown={keepFocus} onclick={() => rich?.editor.chain().focus().toggleBold().run()}>
					<Bold size={15} weight="bold" />
				</button>
				<button type="button" title={m.rte_italic()} aria-label={m.rte_italic()} aria-pressed={rich?.italic ?? false} onmousedown={keepFocus} onclick={() => rich?.editor.chain().focus().toggleItalic().run()}>
					<Italic size={15} />
				</button>
				<button type="button" title={m.rte_underline()} aria-label={m.rte_underline()} aria-pressed={rich?.underline ?? false} onmousedown={keepFocus} onclick={() => rich?.editor.chain().focus().toggleUnderline().run()}>
					<Underline size={15} />
				</button>
				<button type="button" title={m.rte_strike()} aria-label={m.rte_strike()} aria-pressed={rich?.strike ?? false} onmousedown={keepFocus} onclick={() => rich?.editor.chain().focus().toggleStrike().run()}>
					<Strikethrough size={15} />
				</button>
				<span class="lfb-sep" aria-hidden="true"></span>
				<button type="button" title={m.rte_link()} aria-label={m.rte_link()} aria-pressed={rich?.link ?? false} onmousedown={keepFocus} onclick={openLink}>
					<Link size={15} />
				</button>
				{#if rich?.link}
					<button type="button" title={m.rte_unlink()} aria-label={m.rte_unlink()} onmousedown={keepFocus} onclick={() => rich?.editor.chain().focus().extendMarkRange('link').unsetLink().run()}>
						<Unlink size={15} />
					</button>
				{/if}
				<span class="lfb-sep" aria-hidden="true"></span>
				<button type="button" title={m.rte_bullets()} aria-label={m.rte_bullets()} aria-pressed={rich?.bullets ?? false} onmousedown={keepFocus} onclick={() => rich?.editor.chain().focus().toggleBulletList().run()}>
					<ListBullets size={15} />
				</button>
				<button type="button" title={m.rte_numbers()} aria-label={m.rte_numbers()} aria-pressed={rich?.numbers ?? false} onmousedown={keepFocus} onclick={() => rich?.editor.chain().focus().toggleOrderedList().run()}>
					<ListOrdered size={15} />
				</button>
				<span class="lfb-sep" aria-hidden="true"></span>
				<button type="button" title={m.rte_clear()} aria-label={m.rte_clear()} onmousedown={keepFocus} onclick={() => rich?.editor.chain().focus().unsetAllMarks().clearNodes().run()}>
					<RemoveFormatting size={15} />
				</button>
			{/if}
		</div>
	{/if}

	{#if selectedBox && !session}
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
	.lfb-toolbar button[aria-pressed='true'] {
		background: rgba(255, 90, 31, 0.3);
	}
	.lfb-format {
		transform: translateX(-50%);
	}
	.lfb-sep {
		width: 1px;
		height: 18px;
		margin: 0 3px;
		background: rgba(244, 241, 234, 0.2);
	}
	.lfb-link {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px;
		max-width: 340px;
	}
	.lfb-link input {
		all: unset;
		box-sizing: border-box;
		width: 240px;
		height: 28px;
		padding: 0 8px;
		border-radius: 7px;
		background: rgba(244, 241, 234, 0.1);
		color: inherit;
		font: inherit;
	}
	.lfb-link input[aria-invalid='true'] {
		box-shadow: inset 0 0 0 1.5px #ff7a50;
	}
	.lfb-link-error {
		flex-basis: 100%;
		padding: 2px 4px 4px;
		color: #ffb199;
		font-size: 11px;
		line-height: 1.4;
		white-space: normal;
	}
	:global(.lf-inline-editing) {
		outline: 1px dashed rgba(255, 90, 31, 0.6);
		outline-offset: 2px;
		cursor: text;
		caret-color: #ff5a1f;
	}
	:global(.lf-inline-editing .lf-inline-rich) {
		outline: none;
		white-space: pre-wrap;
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
