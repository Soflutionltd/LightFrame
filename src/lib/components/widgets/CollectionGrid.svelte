<!--
  LIGHTFRAME - CollectionGrid Widget
  Renders live items from a site Collection (via `collectionSlug` + SSR `collectionData`)
  or manual key/value `items` cards, 100% static-safe (zero client hydration required).
-->
<script lang="ts">
  import { blockStyle } from '#lib/utils/block-style.js';
  import { publicText, siteLocale } from '#lib/content-i18n/public-text.js';
  import { safeImageSrc } from '#lib/utils/rich-text.js';
  import { resolveCollectionItems, type PublicCollectionData } from '#lib/utils/collections.js';

  const locale = siteLocale();
  let {
    title = 'Items',
    collectionSlug = '',
    limit = 0,
    columns = 3,
    items = [] as Record<string, unknown>[],
    layout = 'grid',
    collectionData = null as PublicCollectionData | null,
    styles = {}
  }: {
    title?: string;
    collectionSlug?: string;
    limit?: number;
    columns?: number;
    layout?: 'grid' | 'list';
    items?: Record<string, unknown>[];
    collectionData?: PublicCollectionData | null;
    styles?: Record<string, string>;
  } = $props();

  let inlineStyles = $derived(blockStyle(styles));
  let safeColumns = $derived(Math.max(1, Math.min(columns, 6)));
  let heading = $derived(title?.trim() || collectionData?.name || '');
  let normalizedItems = $derived(
    resolveCollectionItems(collectionSlug?.trim() ? collectionData : null, items, Number(limit) || 0)
  );
  let fieldMeta = $derived(
    new Map((collectionData?.fields ?? []).map((field) => [field.key, field]))
  );

  function imageFieldOf(item: Record<string, unknown>): string | null {
    for (const [key, value] of Object.entries(item)) {
      if (fieldMeta.get(key)?.type === 'image' && typeof value === 'string') {
        const src = safeImageSrc(value);
        if (src) return src;
      }
    }
    return null;
  }

  function displayEntries(item: Record<string, unknown>): Array<{ key: string; label: string; value: string }> {
    const schemaFields = collectionData?.fields ?? [];
    if (schemaFields.length > 0) {
      return schemaFields
        .filter((f) => f.type !== 'image' && item[f.key] !== undefined && item[f.key] !== '')
        .map((f) => ({
          key: f.key,
          label: f.label || f.key,
          value: typeof item[f.key] === 'boolean' ? (item[f.key] ? '✓' : '—') : String(item[f.key])
        }));
    }
    return Object.entries(item).map(([key, value]) => ({
      key,
      label: key,
      value: typeof value === 'boolean' ? (value ? '✓' : '—') : String(value ?? '')
    }));
  }
</script>

<div
  class="collection-grid"
  class:collection-grid--list={layout === 'list'}
  style="{inlineStyles}; --cg-cols: {safeColumns};"
>
  {#if heading}
    <h2 class="collection-grid-title" data-lf-text="title">{heading}</h2>
  {/if}

  {#if normalizedItems.length === 0}
    <p class="collection-grid-empty">{publicText(locale().lang, 'collectionEmpty')}</p>
  {:else}
    <div class="collection-grid-body">
      {#each normalizedItems as item, i (i)}
        {@const cover = imageFieldOf(item)}
        <div class="collection-card">
          {#if cover}
            <img class="collection-card-image" src={cover} alt="" loading="lazy" decoding="async" />
          {/if}
          {#each displayEntries(item) as entry (entry.key)}
            <div class="collection-row">
              <span class="collection-key">{entry.label}</span>
              <span class="collection-value">{entry.value}</span>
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

  .collection-card-image {
    width: 100%;
    aspect-ratio: 16 / 10;
    object-fit: cover;
    border-radius: 8px;
    margin-bottom: 0.25rem;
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
