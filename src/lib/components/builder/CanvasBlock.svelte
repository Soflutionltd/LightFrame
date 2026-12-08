<!--
  LIGHTFRAME - Canvas Block
  Nested block wrapper: selection, InnerBlocks drop zone, quick toolbar.
-->
<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { widgetName } from '#lib/utils/widget-labels.js';
  import type { Block } from '#lib/types/index.js';
  import type { Component } from 'svelte';
  import { isContainerComponent } from '#lib/utils/widgets.js';
  import { widgetComponentsContext } from './widget-components-context.js';
  import {
    Trash2,
    Copy,
    ChevronUp,
    ChevronDown,
    GripVertical,
    Plus
  } from '#lib/components/icons.js';
  import type { PeerMark } from '#lib/utils/preview-protocol.js';
  import CanvasBlock from './CanvasBlock.svelte';

  let {
    block,
    depth = 0,
    selectedBlockId = null,
    hoveredBlockId = null,
    peerMarks = [],
    isPreviewing = false,
    canMoveUp = false,
    canMoveDown = false,
    onselect,
    onhover,
    ondelete,
    onduplicate,
    index = 0,
    parentId = null,
    onmoveUp,
    onmoveDown,
    ondragstart,
    ondropBetween,
    ondropInto,
    onaddInside
  }: {
    block: Block;
    depth?: number;
    /** Index parmi les frères. Sert au lâcher sur le corps du bloc. */
    index?: number;
    parentId?: string | null;
    selectedBlockId: string | null;
    hoveredBlockId: string | null;
    /** Blocs sélectionnés par les autres personnes présentes. */
    peerMarks?: PeerMark[];
    isPreviewing: boolean;
    canMoveUp?: boolean;
    canMoveDown?: boolean;
    onselect?: (id: string) => void;
    onhover?: (id: string | null) => void;
    ondelete?: (id: string) => void;
    onduplicate?: (id: string) => void;
    onmoveUp?: (id: string) => void;
    onmoveDown?: (id: string) => void;
    ondragstart?: (blockId: string, parentId: string | null) => void;
    /** Drop before this block (sibling). parentId of this block's siblings. */
    ondropBetween?: (parentId: string | null, index: number, e: DragEvent) => void;
    /** Drop into this container at end (or index). */
    ondropInto?: (parentId: string, index: number, e: DragEvent) => void;
    onaddInside?: (parentId: string) => void;
  } = $props();

  let isSelected = $derived(selectedBlockId === block.id);
  let isHovered = $derived(hoveredBlockId === block.id && !isSelected);
  let peerMark = $derived(isPreviewing ? undefined : peerMarks.find((mark) => mark.blockId === block.id));
  let isContainer = $derived(isContainerComponent(block.component));
  let registry = $derived(widgetComponentsContext());
  let Cmp = $derived(registry[block.component] as Component<Record<string, unknown>> | undefined);
  let childBlocks = $derived(block.children ?? []);
  let activeDropIndex = $state<number | null>(null);
  let dropIntoActive = $state(false);

  function setDropEffect(e: DragEvent) {
    if (!e.dataTransfer) return;
    const movingBlock = [...e.dataTransfer.types].includes('application/x-lf-block');
    e.dataTransfer.dropEffect = movingBlock ? 'move' : 'copy';
  }

  function handleClick(e: MouseEvent) {
    e.stopPropagation();
    onselect?.(block.id);
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Delete' || e.key === 'Backspace') {
      const t = e.target;
      if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) return;
      e.preventDefault();
      e.stopPropagation();
      ondelete?.(block.id);
    }
  }

  function handleDragStart(e: DragEvent) {
    if (isPreviewing) return;
    e.stopPropagation();
    const payload = JSON.stringify({ blockId: block.id });
    e.dataTransfer?.setData('text/plain', payload);
    e.dataTransfer?.setData('application/x-lf-block', payload);
    e.dataTransfer!.effectAllowed = 'move';
    ondragstart?.(block.id, null);
  }

  function handleBetweenDragOver(e: DragEvent, at: number) {
    e.preventDefault();
    e.stopPropagation();
    setDropEffect(e);
    activeDropIndex = at;
  }

  function handleBetweenDragLeave(e: DragEvent) {
    const next = e.relatedTarget;
    if (next instanceof Node && e.currentTarget instanceof Node && e.currentTarget.contains(next)) return;
    activeDropIndex = null;
  }

  function handleBetweenDrop(e: DragEvent, at: number, siblingsParentId: string | null) {
    e.preventDefault();
    e.stopPropagation();
    activeDropIndex = null;
    ondropBetween?.(siblingsParentId, at, e);
  }

  /** Lâcher sur le corps du bloc : dans le conteneur, sinon juste après. */
  function handleBodyDragOver(e: DragEvent) {
    if (isPreviewing) return;
    e.preventDefault();
    e.stopPropagation();
    setDropEffect(e);
    dropIntoActive = isContainer;
  }

  function handleBodyDragLeave(e: DragEvent) {
    const next = e.relatedTarget;
    if (next instanceof Node && e.currentTarget instanceof Node && e.currentTarget.contains(next)) return;
    dropIntoActive = false;
  }

  function handleBodyDrop(e: DragEvent) {
    if (isPreviewing) return;
    e.preventDefault();
    e.stopPropagation();
    dropIntoActive = false;
    if (isContainer) {
      ondropInto?.(block.id, childBlocks.length, e);
      return;
    }
    ondropBetween?.(parentId, index + 1, e);
  }

  function handleIntoDragOver(e: DragEvent) {
    if (!isContainer) return;
    e.preventDefault();
    e.stopPropagation();
    setDropEffect(e);
    dropIntoActive = true;
  }

  function handleIntoDragLeave() {
    dropIntoActive = false;
  }

  function handleIntoDrop(e: DragEvent) {
    if (!isContainer) return;
    e.preventDefault();
    e.stopPropagation();
    dropIntoActive = false;
    ondropInto?.(block.id, childBlocks.length, e);
  }
</script>

<!-- Drop zone before this block (sibling insert) -->
{#if !isPreviewing && depth === 0}
  <!-- root between handled by parent Canvas for clarity -->
{/if}

<div
  class="canvas-block"
  class:selected={isSelected}
  class:hovered={isHovered}
  class:previewing={isPreviewing}
  class:container={isContainer}
  class:drop-into={dropIntoActive}
  class:peer={peerMark !== undefined}
  style="--depth: {depth};{peerMark ? ` --peer-color: ${peerMark.color};` : ''}"
  role="button"
  tabindex={isPreviewing ? -1 : 0}
  onclick={handleClick}
  onkeydown={handleKeydown}
  onmouseenter={() => onhover?.(block.id)}
  onmouseleave={() => onhover?.(null)}
  ondragover={handleBodyDragOver}
  ondragleave={handleBodyDragLeave}
  ondrop={handleBodyDrop}
>
  {#if !isPreviewing}
    <div
      class="drag-handle"
      draggable="true"
      ondragstart={handleDragStart}
      title={m.ed_block_drag()}
      role="presentation"
    >
      <GripVertical size={14} />
    </div>
  {/if}

  {#if Cmp}
    {#if isContainer}
      <Cmp {...block.props} styles={block.styles}>
        {#snippet children()}
          <div
            class="inner-blocks"
            class:empty={childBlocks.length === 0}
            class:drop-active={dropIntoActive}
            ondragover={handleIntoDragOver}
            ondragleave={handleIntoDragLeave}
            ondrop={handleIntoDrop}
            role="group"
            aria-label={m.ed_block_inner()}
          >
            {#each childBlocks as child, childIndex (child.id)}
              <div
                class="drop-line"
                class:active={activeDropIndex === childIndex}
                ondragover={(e) => handleBetweenDragOver(e, childIndex)}
                ondragleave={handleBetweenDragLeave}
                ondrop={(e) => handleBetweenDrop(e, childIndex, block.id)}
                role="presentation"
              ></div>
              <CanvasBlock
                block={child}
                depth={depth + 1}
                index={childIndex}
                parentId={block.id}
                {selectedBlockId}
                {hoveredBlockId}
                {peerMarks}
                {isPreviewing}
                canMoveUp={childIndex > 0}
                canMoveDown={childIndex < childBlocks.length - 1}
                {onselect}
                {onhover}
                {ondelete}
                {onduplicate}
                {onmoveUp}
                {onmoveDown}
                {ondragstart}
                {ondropBetween}
                {ondropInto}
                {onaddInside}
              />
            {/each}
            {#if childBlocks.length > 0}
              <div
                class="drop-line"
                class:active={activeDropIndex === childBlocks.length}
                ondragover={(e) => handleBetweenDragOver(e, childBlocks.length)}
                ondragleave={handleBetweenDragLeave}
                ondrop={(e) => handleBetweenDrop(e, childBlocks.length, block.id)}
                role="presentation"
              ></div>
            {/if}
            {#if !isPreviewing}
              <button
                type="button"
                class="inner-appender"
                onclick={(e) => {
                  e.stopPropagation();
                  onselect?.(block.id);
                  onaddInside?.(block.id);
                }}
              >
                <Plus size={14} />
                {m.ed_block_add()}
              </button>
            {/if}
          </div>
        {/snippet}
      </Cmp>
    {:else}
      <Cmp {...block.props} styles={block.styles} />
    {/if}
  {:else}
    <div class="missing-widget">{m.ed_block_unknown({ name: block.component })}</div>
  {/if}

  {#if peerMark}
    <div class="peer-tag">{peerMark.name}</div>
  {/if}

  {#if !isPreviewing && (isSelected || isHovered)}
    <div class="block-overlay">
      <div class="block-label">{widgetName(block.component)}</div>
      {#if isSelected}
        <div class="block-actions" role="toolbar" aria-label={m.ed_block_actions()}>
          <button
            type="button"
            class="action-btn"
            disabled={!canMoveUp}
            onclick={(e) => {
              e.stopPropagation();
              onmoveUp?.(block.id);
            }}
            title={m.ed_move_up()}
          >
            <ChevronUp size={14} />
          </button>
          <button
            type="button"
            class="action-btn"
            disabled={!canMoveDown}
            onclick={(e) => {
              e.stopPropagation();
              onmoveDown?.(block.id);
            }}
            title={m.ed_move_down()}
          >
            <ChevronDown size={14} />
          </button>
          <button
            type="button"
            class="action-btn"
            onclick={(e) => {
              e.stopPropagation();
              onduplicate?.(block.id);
            }}
            title={m.common_duplicate()}
          >
            <Copy size={14} />
          </button>
          <button
            type="button"
            class="action-btn danger"
            onclick={(e) => {
              e.stopPropagation();
              ondelete?.(block.id);
            }}
            title={m.common_delete()}
          >
            <Trash2 size={14} />
          </button>
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  /* Same reset as the published site (SitePage): admin heading colours must not leak into the preview. */
  :global(.canvas-block :where(h1, h2, h3, h4, h5, h6, p)) {
    color: inherit;
  }

  .canvas-block {
    position: relative;
    outline: none;
    cursor: pointer;
    transition: box-shadow 150ms ease;
  }

  .canvas-block:focus-visible {
    box-shadow: inset 0 0 0 2px var(--color-selection, #0a84ff);
  }

  .canvas-block.hovered {
    box-shadow: inset 0 0 0 2px rgba(10, 132, 255, 0.4);
  }

  .canvas-block.selected {
    box-shadow: inset 0 0 0 2px var(--color-selection, #0a84ff);
  }

  .canvas-block.peer {
    box-shadow: inset 0 0 0 2px var(--peer-color);
  }

  .canvas-block.peer.selected {
    box-shadow:
      inset 0 0 0 2px var(--color-selection, #0a84ff),
      inset 0 0 0 4px var(--peer-color);
  }

  .peer-tag {
    position: absolute;
    top: 0;
    right: 0;
    z-index: 5;
    max-width: 60%;
    padding: 2px 8px;
    overflow: hidden;
    border-radius: 0 0 0 6px;
    background: var(--peer-color);
    color: white;
    font-size: 11px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
    pointer-events: none;
  }

  .canvas-block.drop-into .inner-blocks {
    outline: 2px dashed var(--color-selection, #0a84ff);
    outline-offset: -2px;
    background: rgba(10, 132, 255, 0.04);
  }

  .canvas-block.previewing {
    cursor: default;
  }

  .drag-handle {
    position: absolute;
    left: 4px;
    top: 50%;
    transform: translateY(-50%);
    z-index: 5;
    width: 22px;
    height: 28px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--color-text-muted);
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: 6px;
    cursor: grab;
    opacity: 0;
    transition: opacity 150ms ease;
    pointer-events: auto;
  }

  .canvas-block:hover .drag-handle,
  .canvas-block.selected .drag-handle {
    opacity: 1;
  }

  .drag-handle:active {
    cursor: grabbing;
  }

  .inner-blocks {
    min-height: 48px;
    display: flex;
    flex-direction: column;
    gap: 0;
    width: 100%;
  }

  .inner-blocks.empty {
    min-height: 72px;
    padding: 8px;
  }

  .drop-line {
    height: 18px;
    margin: -5px 0;
    position: relative;
    z-index: 4;
  }

  .drop-line.active::after,
  .drop-line:hover::after {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    top: 50%;
    height: 3px;
    background: var(--color-selection, #0a84ff);
    border-radius: 2px;
    transform: translateY(-50%);
  }

  .inner-appender {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    margin: 8px auto 12px;
    padding: 8px 14px;
    font-size: 12px;
    font-weight: 600;
    color: var(--color-selection, #0a84ff);
    background: rgba(10, 132, 255, 0.08);
    border: 1px dashed rgba(10, 132, 255, 0.35);
    border-radius: 10px;
    cursor: pointer;
    transition: all 150ms ease;
  }

  .inner-appender:hover {
    background: rgba(10, 132, 255, 0.12);
  }

  .missing-widget {
    padding: 24px;
    text-align: center;
    color: var(--color-text-muted);
    font-size: 13px;
  }

  .block-overlay {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    pointer-events: none;
    z-index: 6;
  }

  .block-label {
    position: absolute;
    top: -26px;
    left: 0;
    padding: 4px 10px;
    background: var(--color-selection, #0a84ff);
    color: white;
    font-size: 11px;
    font-weight: 500;
    border-radius: 6px 6px 0 0;
    pointer-events: auto;
    box-shadow: var(--shadow-sm);
  }

  .block-actions {
    position: absolute;
    top: -30px;
    right: 0;
    display: flex;
    gap: 4px;
    pointer-events: auto;
  }

  .action-btn {
    width: 28px;
    height: 28px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--color-bg-primary);
    color: var(--color-text-primary);
    border: 1px solid var(--color-border);
    border-radius: 8px;
    cursor: pointer;
    transition: all 150ms ease;
    box-shadow: var(--shadow-sm);
  }

  .action-btn:hover:not(:disabled) {
    border-color: var(--color-selection, #0a84ff);
    color: var(--color-selection, #0a84ff);
  }

  .action-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }

  .action-btn.danger {
    background: var(--color-error);
    border-color: transparent;
    color: white;
  }

  .action-btn.danger:hover:not(:disabled) {
    filter: brightness(1.05);
    color: white;
  }
</style>
