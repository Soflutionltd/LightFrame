<!--
  LIGHTFRAME - Testimonials Widget
  Responsive quotes & client reviews grid (100% static-safe).
-->
<script lang="ts">
  import { blockStyle } from '#lib/utils/block-style.js';
  import { safeImageSrc } from '#lib/utils/rich-text.js';

  interface TestimonialItem {
    quote?: string;
    author?: string;
    role?: string;
    avatar?: string;
  }

  let {
    title = '',
    columns = 3,
    items = [] as TestimonialItem[],
    styles = {}
  }: {
    title?: string;
    columns?: number;
    items?: TestimonialItem[];
    styles?: Record<string, string>;
  } = $props();

  let inlineStyles = $derived(blockStyle(styles));
  let safeCols = $derived(Math.max(1, Math.min(3, Number(columns) || 3)));
  let safeItems = $derived(Array.isArray(items) ? items : []);
</script>

<div class="lf-testi" style={inlineStyles}>
  {#if title}
    <h2 class="lf-testi-title">{title}</h2>
  {/if}
  <div class="lf-testi-grid" style:--cols={safeCols}>
    {#each safeItems as item, idx (idx)}
      {@const avatar = safeImageSrc(item.avatar)}
      <figure class="lf-testi-card">
        <blockquote class="lf-testi-quote">“{item.quote || ''}”</blockquote>
        <figcaption class="lf-testi-meta">
          {#if avatar}
            <img class="lf-testi-avatar" src={avatar} alt={item.author || ''} loading="lazy" />
          {/if}
          <div>
            {#if item.author}
              <div class="lf-testi-author">{item.author}</div>
            {/if}
            {#if item.role}
              <div class="lf-testi-role">{item.role}</div>
            {/if}
          </div>
        </figcaption>
      </figure>
    {/each}
  </div>
</div>

<style>
  .lf-testi {
    width: 100%;
    color: var(--site-text, #111111);
  }

  .lf-testi-title {
    margin: 0 0 1.75rem;
    font-family: var(--site-font-heading, inherit);
    font-size: clamp(1.5rem, 3vw, 2.25rem);
  }

  .lf-testi-grid {
    display: grid;
    grid-template-columns: repeat(var(--cols, 3), minmax(0, 1fr));
    gap: 1.25rem;
  }

  @media (max-width: 820px) {
    .lf-testi-grid {
      grid-template-columns: 1fr;
    }
  }

  .lf-testi-card {
    margin: 0;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 1.25rem;
    padding: 1.5rem;
    border: 1px solid var(--site-border, #e5e7eb);
    border-radius: var(--site-radius, 12px);
    background: var(--site-bg, #ffffff);
  }

  .lf-testi-quote {
    margin: 0;
    font-size: 1rem;
    line-height: 1.65;
  }

  .lf-testi-meta {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .lf-testi-avatar {
    width: 40px;
    height: 40px;
    border-radius: 999px;
    object-fit: cover;
    flex-shrink: 0;
  }

  .lf-testi-author {
    font-weight: 600;
    font-size: 0.92rem;
  }

  .lf-testi-role {
    font-size: 0.82rem;
    color: var(--site-muted, #64748b);
  }
</style>
