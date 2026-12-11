<!--
  LIGHTFRAME - CollectionLoop Widget
  Container that repeats its nested children for each item of a CMS Collection,
  binding `item.*` fields dynamically via `block.bindings` (100% static-safe).
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { blockStyle } from '#lib/utils/block-style.js';

  let {
    collectionSlug: _collectionSlug = '',
    limit: _limit = 6,
    columns = 3,
    gap = '24px',
    styles = {},
    children
  }: {
    collectionSlug?: string;
    limit?: number;
    columns?: number;
    gap?: string;
    styles?: Record<string, string>;
    children?: Snippet;
  } = $props();

  let inlineStyles = $derived(blockStyle(styles));
  let safeCols = $derived(Math.max(1, Math.min(6, Number(columns) || 3)));
</script>

<div class="lf-loop" style={inlineStyles} style:--cols={safeCols} style:--gap={gap || '24px'}>
  {#if children}
    {@render children()}
  {:else}
    <div class="lf-loop-empty">CollectionLoop</div>
  {/if}
</div>

<style>
  .lf-loop {
    display: grid;
    grid-template-columns: repeat(var(--cols, 3), minmax(0, 1fr));
    gap: var(--gap, 24px);
    width: 100%;
  }

  @media (max-width: 900px) {
    .lf-loop {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 600px) {
    .lf-loop {
      grid-template-columns: 1fr;
    }
  }

  .lf-loop-empty {
    grid-column: 1 / -1;
    padding: 2rem;
    border: 1px dashed var(--site-border, #cbd5e1);
    border-radius: 10px;
    text-align: center;
    color: var(--site-muted, #64748b);
    font-size: 0.9rem;
  }
</style>
