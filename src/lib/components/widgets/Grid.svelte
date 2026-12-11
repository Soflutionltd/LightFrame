<!--
  LIGHTFRAME - Grid layout widget (multi-column)
-->
<script lang="ts">
  import { blockStyle } from '#lib/utils/block-style.js';
  import type { Snippet } from 'svelte';

  let {
    columns = 3,
    gap = '20px',
    alignItems = 'start',
    templateColumns = '',
    styles = {},
    children
  }: {
    columns?: number;
    gap?: string;
    alignItems?: 'start' | 'center' | 'end' | 'stretch';
    templateColumns?: string;
    styles?: Record<string, string>;
    children?: Snippet;
  } = $props();

  let inlineStyles = $derived(
    blockStyle(styles)
  );

  let safeColumns = $derived(Math.max(1, Math.min(columns, 12)));
  let safeTemplate = $derived(
    templateColumns && /^[0-9a-zA-Z.%(),\s-]+$/.test(templateColumns.trim()) ? templateColumns.trim() : ''
  );
</script>

<div
  class="lf-grid"
  class:has-custom-template={Boolean(safeTemplate)}
  style="{inlineStyles}; --lf-grid-columns: {safeColumns}; --lf-grid-columns-narrow: {Math.min(safeColumns, 2)}; {safeTemplate ? `--lf-grid-template: ${safeTemplate};` : ''} align-items: {alignItems}; gap: {gap}; width: 100%;"
>
  {#if children}
    {@render children()}
  {:else}
    <div class="lf-grid-placeholder">Grid — add blocks here</div>
  {/if}
</div>

<style>
  .lf-grid {
    display: grid;
    grid-template-columns: repeat(var(--lf-grid-columns), minmax(0, 1fr));
    align-items: start;
  }

  .lf-grid.has-custom-template {
    grid-template-columns: var(--lf-grid-template);
  }

  /* Écran étroit : deux colonnes au plus, puis une seule sur téléphone, pour que rien ne se chevauche. */
  @media (max-width: 900px) {
    .lf-grid {
      grid-template-columns: repeat(var(--lf-grid-columns-narrow), minmax(0, 1fr));
    }
  }

  @media (max-width: 560px) {
    .lf-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  .lf-grid-placeholder {
    grid-column: 1 / -1;
    padding: 2.5rem;
    text-align: center;
    color: #9ca3af;
    font-size: 14px;
    border: 2px dashed #e5e7eb;
    border-radius: 12px;
    background: #f9fafb;
  }
</style>
