<!--
  LIGHTFRAME - Canvas
  Root editing surface with nested InnerBlocks drop support.
-->
<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import type { Block, Device, WidgetDefinition } from '#lib/types/index.js';
  import { DEVICE_WIDTHS } from '#lib/types/index.js';
  import { createBlockFromWidget } from '#lib/utils/widgets.js';
  import type { PeerMark } from '#lib/utils/preview-protocol.js';
  import type { ExtensionId } from '#lib/extensions/index.js';
  import {
    buildCoreWidgetComponents,
    buildWidgetComponents,
    type WidgetComponentMap
  } from '#lib/utils/widget-registry.js';
  import { setWidgetComponentsContext } from './widget-components-context.js';
  import CanvasBlock from './CanvasBlock.svelte';

  let {
    lang,
    extensions = [] as ExtensionId[],
    blocks = [],
    selectedBlockId = null,
    hoveredBlockId = null,
    peerMarks = [],
    device = 'desktop',
    isPreviewing = false,
    canMoveUp,
    canMoveDown,
    onselectBlock,
    onhoverBlock,
    ondeleteBlock,
    onduplicateBlock,
    onmoveUp,
    onmoveDown,
    onmoveBlockTo,
    oninsertBlock,
    onrequestInserter
  }: {
    /** Langue principale du site, pour les textes d'exemple des widgets insérés. */
    lang?: string;
    /** Extensions actives du site (registre de widgets du canevas). */
    extensions?: ExtensionId[];
    blocks: Block[];
    selectedBlockId: string | null;
    hoveredBlockId: string | null;
    /** Blocs sélectionnés par les autres personnes présentes. */
    peerMarks?: PeerMark[];
    device: Device;
    isPreviewing: boolean;
    canMoveUp?: (id: string) => boolean;
    canMoveDown?: (id: string) => boolean;
    onselectBlock?: (id: string | null) => void;
    onhoverBlock?: (id: string | null) => void;
    ondeleteBlock?: (id: string) => void;
    onduplicateBlock?: (id: string) => void;
    onmoveUp?: (id: string) => void;
    onmoveDown?: (id: string) => void;
    /** Move existing block or insert new widget at parent/index */
    onmoveBlockTo?: (blockId: string, parentId: string | null, index: number) => void;
    oninsertBlock?: (block: Block, parentId: string | null, index: number) => void;
    onrequestInserter?: (parentId: string | null) => void;
  } = $props();

  let canvasWidth = $derived(DEVICE_WIDTHS[device as keyof typeof DEVICE_WIDTHS]);
  let widgetComponents = $state<WidgetComponentMap>(buildCoreWidgetComponents());
  $effect.pre(() => {
    const active = extensions;
    let cancelled = false;
    void buildWidgetComponents(active).then((registry) => {
      if (!cancelled) widgetComponents = registry;
    });
    return () => {
      cancelled = true;
    };
  });
  setWidgetComponentsContext(() => widgetComponents);
  let activeDropKey = $state<string | null>(null);

  function handleCanvasClick(e: MouseEvent) {
    if (e.target === e.currentTarget) {
      onselectBlock?.(null);
    }
  }

  function parseDrop(e: DragEvent): { kind: 'widget'; widget: WidgetDefinition } | { kind: 'block'; blockId: string } | null {
    const dt = e.dataTransfer;
    if (!dt) return null;
    const candidates = [dt.getData('application/x-lf-block'), dt.getData('widget'), dt.getData('text/plain')];
    for (const raw of candidates) {
      if (!raw) continue;
      try {
        const data = JSON.parse(raw) as { blockId?: string; id?: string };
        if (data.blockId) return { kind: 'block', blockId: data.blockId };
        if (data.id) return { kind: 'widget', widget: data as WidgetDefinition };
      } catch {
        /* ignore */
      }
    }
    return null;
  }

  function applyDrop(parentId: string | null, index: number, e: DragEvent) {
    const parsed = parseDrop(e);
    if (!parsed) return;
    if (parsed.kind === 'block') {
      onmoveBlockTo?.(parsed.blockId, parentId, index);
      return;
    }
    const block = createBlockFromWidget(parsed.widget.id, lang);
    if (block) oninsertBlock?.(block, parentId, index);
  }

  function handleRootDrop(e: DragEvent, index: number) {
    e.preventDefault();
    e.stopPropagation();
    activeDropKey = null;
    applyDrop(null, index, e);
  }

  function handleRootDragOver(e: DragEvent, key: string) {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) {
      const movingBlock = [...e.dataTransfer.types].includes('application/x-lf-block');
      e.dataTransfer.dropEffect = movingBlock ? 'move' : 'copy';
    }
    activeDropKey = key;
  }
</script>

<div class="canvas-container" role="region" aria-label={m.ed_canvas_label()}>
  <div
    class="canvas"
    class:previewing={isPreviewing}
    style="width: {canvasWidth}px;"
    onclick={handleCanvasClick}
    role="presentation"
    ondragover={(e) => e.preventDefault()}
    ondrop={(e) => {
      e.preventDefault();
      // Drop on empty canvas / trailing area → append root
      if (blocks.length === 0) {
        applyDrop(null, 0, e);
      } else {
        applyDrop(null, blocks.length, e);
      }
    }}
  >
    {#if blocks.length === 0}
      <div class="empty-state">
        <div class="empty-icon">
          <svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <rect width="18" height="18" x="3" y="3" rx="2" />
            <path d="M12 8v8" />
            <path d="M8 12h8" />
          </svg>
        </div>
        <p class="empty-title">{m.ed_canvas_empty_title()}</p>
        <p class="empty-description">{m.ed_canvas_empty_body()}</p>
      </div>
    {:else}
      {#each blocks as block, index (block.id)}
        <div
          class="root-drop"
          class:active={activeDropKey === `root-${index}`}
          ondragover={(e) => handleRootDragOver(e, `root-${index}`)}
          ondragleave={() => (activeDropKey = null)}
          ondrop={(e) => handleRootDrop(e, index)}
          role="presentation"
        ></div>
        <CanvasBlock
          {block}
          depth={0}
          {index}
          parentId={null}
          {selectedBlockId}
          {hoveredBlockId}
          {peerMarks}
          {isPreviewing}
          canMoveUp={canMoveUp?.(block.id) ?? index > 0}
          canMoveDown={canMoveDown?.(block.id) ?? index < blocks.length - 1}
          onselect={(id) => onselectBlock?.(id)}
          onhover={(id) => onhoverBlock?.(id)}
          ondelete={(id) => ondeleteBlock?.(id)}
          onduplicate={(id) => onduplicateBlock?.(id)}
          onmoveUp={(id) => onmoveUp?.(id)}
          onmoveDown={(id) => onmoveDown?.(id)}
          ondropBetween={(parentId, i, e) => {
            applyDrop(parentId, i, e);
          }}
          ondropInto={(parentId, i, e) => {
            applyDrop(parentId, i, e);
          }}
          onaddInside={(parentId) => onrequestInserter?.(parentId)}
        />
      {/each}
      <div
        class="root-drop"
        class:active={activeDropKey === `root-end`}
        ondragover={(e) => handleRootDragOver(e, 'root-end')}
        ondragleave={() => (activeDropKey = null)}
        ondrop={(e) => handleRootDrop(e, blocks.length)}
        role="presentation"
      ></div>
    {/if}
  </div>
</div>

<style>
  .canvas-container {
    flex: 1;
    display: flex;
    justify-content: center;
    padding: 40px;
    overflow: auto;
    background: var(--color-bg-canvas);
    background-image: radial-gradient(circle at 1px 1px, rgba(0, 0, 0, 0.03) 1px, transparent 0);
    background-size: 20px 20px;
  }

  .canvas {
    background: white;
    min-height: calc(100vh - 200px);
    border-radius: var(--radius-lg);
    box-shadow:
      0 0 0 1px rgba(0, 0, 0, 0.04),
      var(--shadow-xl);
    transition: width var(--transition-smooth);
    overflow: hidden;
  }

  .canvas.previewing {
    pointer-events: none;
  }

  .root-drop {
    height: 18px;
    margin: -4px 0;
    position: relative;
    z-index: 4;
  }

  .root-drop.active::after {
    content: '';
    position: absolute;
    left: 12px;
    right: 12px;
    top: 50%;
    height: 3px;
    background: var(--color-selection, #0a84ff);
    border-radius: 2px;
    transform: translateY(-50%);
  }

  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    min-height: 400px;
    padding: 60px 40px;
    text-align: center;
  }

  .empty-icon {
    width: 80px;
    height: 80px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--color-primary-50);
    border-radius: var(--radius-xl);
    color: var(--color-primary);
    margin-bottom: 24px;
  }

  .empty-title {
    font-size: 18px;
    font-weight: 600;
    color: var(--color-text-primary);
    margin: 0 0 8px 0;
  }

  .empty-description {
    font-size: 14px;
    color: var(--color-text-muted);
    margin: 0;
  }
</style>
