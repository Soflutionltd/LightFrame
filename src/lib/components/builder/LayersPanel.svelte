<!--
  LIGHTFRAME - Layers Panel (Gutenberg List View)
  Tree of blocks for select / reorder / nest awareness.
-->
<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { widgetName } from '#lib/utils/widget-labels.js';
  import type { Block } from '#lib/types/index.js';
  import { isContainerComponent } from '#lib/utils/widgets.js';
  import {
    ChevronRight,
    ChevronDown,
    Layers,
    Trash2,
    GripVertical
  } from '#lib/components/icons.js';

  let {
    blocks = [],
    selectedBlockId = null,
    onselect,
    ondelete,
    onmoveUp,
    onmoveDown
  }: {
    blocks: Block[];
    selectedBlockId: string | null;
    onselect?: (id: string) => void;
    ondelete?: (id: string) => void;
    onmoveUp?: (id: string) => void;
    onmoveDown?: (id: string) => void;
  } = $props();

  let expanded = $state<Record<string, boolean>>({});

  function isExpanded(id: string): boolean {
    return expanded[id] !== false; // default open
  }

  function toggle(id: string, e: MouseEvent) {
    e.stopPropagation();
    expanded = { ...expanded, [id]: !isExpanded(id) };
  }

  function countAll(list: Block[]): number {
    let n = list.length;
    for (const b of list) {
      if (b.children) n += countAll(b.children);
    }
    return n;
  }

  let total = $derived(countAll(blocks));
</script>

<aside class="layers-panel">
  <div class="panel-header">
    <div class="header-title">
      <Layers size={16} />
      <h2>{m.ed_layers()}</h2>
    </div>
    <span class="count">{total}</span>
  </div>

  <div class="panel-content">
    {#if blocks.length === 0}
      <p class="empty">{m.ed_layers_empty()}</p>
    {:else}
      <ul class="tree" role="tree">
        {#snippet layerNode(block: Block, depth: number, index: number, siblings: Block[])}
          {@const hasChildren = Boolean(block.children?.length)}
          {@const container = isContainerComponent(block.component)}
          <li
            class="node"
            class:selected={selectedBlockId === block.id}
            class:container
            style="--d: {depth};"
            role="treeitem"
            aria-selected={selectedBlockId === block.id}
          >
            <div
              class="row"
              onclick={() => onselect?.(block.id)}
              onkeydown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onselect?.(block.id);
                }
              }}
              role="button"
              tabindex="0"
            >
              {#if container}
                <button
                  type="button"
                  class="expand"
                  onclick={(e) => toggle(block.id, e)}
                  aria-label={isExpanded(block.id) ? m.ed_collapse() : m.ed_expand()}
                >
                  {#if isExpanded(block.id)}
                    <ChevronDown size={14} />
                  {:else}
                    <ChevronRight size={14} />
                  {/if}
                </button>
              {:else}
                <span class="expand-spacer"></span>
              {/if}
              <GripVertical size={12} class="grip" />
              <span class="name">{widgetName(block.component)}</span>
              {#if hasChildren}
                <span class="badge">{block.children?.length}</span>
              {/if}
              <div class="row-actions">
                <button
                  type="button"
                  class="icon-btn"
                  disabled={index <= 0}
                  onclick={(e) => {
                    e.stopPropagation();
                    onmoveUp?.(block.id);
                  }}
                  title={m.ed_move_up()}
                >
                  ↑
                </button>
                <button
                  type="button"
                  class="icon-btn"
                  disabled={index >= siblings.length - 1}
                  onclick={(e) => {
                    e.stopPropagation();
                    onmoveDown?.(block.id);
                  }}
                  title={m.ed_move_down()}
                >
                  ↓
                </button>
                <button
                  type="button"
                  class="icon-btn danger"
                  onclick={(e) => {
                    e.stopPropagation();
                    ondelete?.(block.id);
                  }}
                  title={m.common_delete()}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </div>
            {#if container && isExpanded(block.id)}
              <ul class="tree nested" role="group">
                {#each block.children ?? [] as child, i (child.id)}
                  {@render layerNode(child, depth + 1, i, block.children ?? [])}
                {/each}
                {#if !(block.children?.length)}
                  <li class="empty-child">{m.ed_layers_empty_child()}</li>
                {/if}
              </ul>
            {/if}
          </li>
        {/snippet}

        {#each blocks as block, i (block.id)}
          {@render layerNode(block, 0, i, blocks)}
        {/each}
      </ul>
    {/if}
  </div>
</aside>

<style>
  .layers-panel {
    width: 280px;
    height: 100%;
    display: flex;
    flex-direction: column;
    background: var(--color-bg-primary);
    border-right: 1px solid var(--color-border);
    flex-shrink: 0;
  }

  .panel-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 16px 18px;
    border-bottom: 1px solid var(--color-border);
  }

  .header-title {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--color-text-primary);
  }

  .header-title h2 {
    margin: 0;
    font-size: 14px;
    font-weight: 700;
    letter-spacing: -0.02em;
  }

  .count {
    font-size: 11px;
    font-weight: 600;
    color: var(--color-text-muted);
    background: var(--color-bg-secondary);
    padding: 2px 8px;
    border-radius: 999px;
  }

  .panel-content {
    flex: 1;
    overflow: auto;
    padding: 10px 8px 24px;
  }

  .empty {
    margin: 24px 12px;
    font-size: 13px;
    color: var(--color-text-muted);
    line-height: 1.5;
  }

  .tree {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .tree.nested {
    margin-left: 8px;
    padding-left: 8px;
    border-left: 1px solid var(--color-border);
  }

  .node {
    margin: 2px 0;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 7px 8px;
    padding-left: calc(8px + var(--d, 0) * 4px);
    border-radius: 10px;
    cursor: pointer;
    transition: background 150ms ease;
  }

  .row:hover {
    background: var(--color-bg-secondary);
  }

  .node.selected > .row {
    background: var(--color-primary-50);
    color: var(--color-primary);
  }

  .expand {
    width: 22px;
    height: 22px;
    display: flex;
    align-items: center;
    justify-content: center;
    border: none;
    background: transparent;
    color: inherit;
    cursor: pointer;
    border-radius: 6px;
    padding: 0;
  }

  .expand:hover {
    background: rgba(0, 0, 0, 0.05);
  }

  .expand-spacer {
    width: 22px;
    flex-shrink: 0;
  }

  :global(.grip) {
    color: var(--color-text-muted);
    flex-shrink: 0;
    opacity: 0.5;
  }

  .name {
    flex: 1;
    min-width: 0;
    font-size: 13px;
    font-weight: 550;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .badge {
    font-size: 10px;
    font-weight: 700;
    color: var(--color-text-muted);
    background: var(--color-bg-secondary);
    padding: 1px 6px;
    border-radius: 999px;
  }

  .row-actions {
    display: flex;
    gap: 2px;
    opacity: 0;
    transition: opacity 150ms ease;
  }

  .row:hover .row-actions,
  .node.selected > .row .row-actions {
    opacity: 1;
  }

  .icon-btn {
    width: 22px;
    height: 22px;
    display: flex;
    align-items: center;
    justify-content: center;
    border: none;
    background: transparent;
    color: var(--color-text-muted);
    border-radius: 6px;
    cursor: pointer;
    font-size: 11px;
    padding: 0;
  }

  .icon-btn:hover:not(:disabled) {
    background: rgba(0, 0, 0, 0.06);
    color: var(--color-text-primary);
  }

  .icon-btn:disabled {
    opacity: 0.3;
    cursor: not-allowed;
  }

  .icon-btn.danger:hover:not(:disabled) {
    color: var(--color-error);
  }

  .empty-child {
    list-style: none;
    padding: 8px 12px;
    font-size: 11px;
    color: var(--color-text-muted);
    font-style: italic;
  }
</style>
