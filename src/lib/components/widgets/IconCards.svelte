<!--
  LIGHTFRAME - IconCards Widget
  Responsive feature / service cards grid (100% static-safe).
-->
<script lang="ts">
  import { blockStyle } from '#lib/utils/block-style.js';
  import { safeLinkHref } from '#lib/utils/rich-text.js';

  interface CardItem {
    badge?: string;
    title?: string;
    description?: string;
    link?: string;
  }

  let {
    title = '',
    columns = 3,
    variant = 'card',
    items = [] as CardItem[],
    styles = {}
  }: {
    title?: string;
    columns?: number;
    variant?: 'card' | 'minimal';
    items?: CardItem[];
    styles?: Record<string, string>;
  } = $props();

  let inlineStyles = $derived(blockStyle(styles));
  let safeCols = $derived(Math.max(1, Math.min(4, Number(columns) || 3)));
  let safeItems = $derived(Array.isArray(items) ? items : []);
</script>

<div class="lf-ic" class:is-minimal={variant === 'minimal'} style={inlineStyles}>
  {#if title}
    <h2 class="lf-ic-title">{title}</h2>
  {/if}
  <div class="lf-ic-grid" style:--cols={safeCols}>
    {#each safeItems as item, idx (idx)}
      {@const href = item.link ? (safeLinkHref(item.link) ?? '') : ''}
      <article class="lf-ic-card">
        {#if item.badge}
          <span class="lf-ic-badge">{item.badge}</span>
        {/if}
        {#if item.title}
          <h3 class="lf-ic-h">{item.title}</h3>
        {/if}
        {#if item.description}
          <p class="lf-ic-desc">{item.description}</p>
        {/if}
        {#if href}
          <a class="lf-ic-link" {href}>→</a>
        {/if}
      </article>
    {/each}
  </div>
</div>

<style>
  .lf-ic {
    width: 100%;
    color: var(--site-text, #111111);
  }

  .lf-ic-title {
    margin: 0 0 1.75rem;
    font-family: var(--site-font-heading, inherit);
    font-size: clamp(1.5rem, 3vw, 2.25rem);
  }

  .lf-ic-grid {
    display: grid;
    grid-template-columns: repeat(var(--cols, 3), minmax(0, 1fr));
    gap: 1.25rem;
  }

  @media (max-width: 900px) {
    .lf-ic-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 600px) {
    .lf-ic-grid {
      grid-template-columns: 1fr;
    }
  }

  .lf-ic-card {
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
    padding: 1.5rem;
    border: 1px solid var(--site-border, #e5e7eb);
    border-radius: var(--site-radius, 12px);
    background: var(--site-bg, #ffffff);
  }

  .lf-ic.is-minimal .lf-ic-card {
    border: 0;
    padding: 0.75rem 0;
    background: transparent;
  }

  .lf-ic-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    align-self: flex-start;
    min-width: 2rem;
    height: 2rem;
    padding: 0 0.6rem;
    border-radius: 999px;
    background: color-mix(in srgb, var(--site-primary, #111111) 10%, transparent);
    color: var(--site-primary, #111111);
    font-size: 0.85rem;
    font-weight: 600;
  }

  .lf-ic-h {
    margin: 0.25rem 0 0;
    font-family: var(--site-font-heading, inherit);
    font-size: 1.15rem;
    line-height: 1.3;
  }

  .lf-ic-desc {
    margin: 0;
    color: var(--site-muted, #52525b);
    line-height: 1.6;
    font-size: 0.95rem;
  }

  .lf-ic-link {
    margin-top: auto;
    padding-top: 0.5rem;
    color: var(--site-primary, #111111);
    text-decoration: none;
    font-weight: 600;
  }
</style>
