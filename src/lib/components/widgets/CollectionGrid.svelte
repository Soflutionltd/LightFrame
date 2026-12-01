<!--
  LIGHTFRAME - CollectionGrid Widget
  Generic key/value cards from a collection
-->
<script lang="ts">
  import { blockStyle } from '#lib/utils/block-style.js';
  import { publicText, siteLocale } from '#lib/content-i18n/public-text.js';
  const locale = siteLocale();
  let {
    title = 'Items',
    columns = 3,
    items = [] as Record<string, unknown>[],
    layout = 'grid',
    styles = {}
  }: {
    title?: string;
    columns?: number;
    layout?: 'grid' | 'list';
    items?: Record<string, unknown>[];
    styles?: Record<string, string>;
  } = $props();

  let inlineStyles = $derived(
    blockStyle(styles)
  );

  let safeColumns = $derived(Math.max(1, Math.min(columns, 6)));

  let normalizedItems = $derived.by(() => {
    const raw = items;
    if (Array.isArray(raw)) return raw as Record<string, unknown>[];
    if (typeof raw === 'string') {
      try {
        const parsed = JSON.parse(raw) as unknown;
        return Array.isArray(parsed) ? (parsed as Record<string, unknown>[]) : [];
      } catch {
        return [];
      }
    }
    return [];
  });
</script>

<div
  class="collection-grid"
  class:collection-grid--list={layout === 'list'}
  style="{inlineStyles}; --cg-cols: {safeColumns};"
>
  {#if title?.trim()}
    <h2 class="collection-grid-title">{title}</h2>
  {/if}

  {#if normalizedItems.length === 0}
    <p class="collection-grid-empty">{publicText(locale().lang, 'collectionEmpty')}</p>
  {:else}
    <div class="collection-grid-body">
      {#each normalizedItems as item, i (i)}
        <div class="collection-card">
          {#each Object.entries(item) as [key, value] (key)}
            <div class="collection-row">
              <span class="collection-key">{key}</span>
              <span class="collection-value">{String(value)}</span>
            </div>
          {/each}
        </div>
      {/each}
    </div>
  {/if}
</div>

<style>
  .collection-grid {
    width: 100%;
  }

  .collection-grid-title {
    margin: 0 0 1.25rem 0;
    font-size: 1.5rem;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: inherit;
  }

  .collection-grid-empty {
    margin: 0;
    font-size: 0.9375rem;
    color: #6b7280;
  }

  .collection-grid-body {
    display: grid;
    grid-template-columns: repeat(var(--cg-cols, 3), minmax(0, 1fr));
    gap: 1.25rem;
  }

  .collection-grid--list .collection-grid-body {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  @media (max-width: 768px) {
    .collection-grid-body {
      grid-template-columns: 1fr;
    }
  }

  .collection-card {
    border: 1px solid rgba(0, 0, 0, 0.06);
    border-radius: 12px;
    padding: 1.25rem;
    background: #fafafa;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
  }

  .collection-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
    gap: 0.75rem;
    align-items: start;
    font-size: 0.875rem;
    line-height: 1.5;
  }

  .collection-key {
    font-weight: 600;
    color: #374151;
    word-break: break-word;
  }

  .collection-value {
    color: #6b7280;
    word-break: break-word;
  }
</style>
