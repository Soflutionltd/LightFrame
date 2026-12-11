<!--
  LIGHTFRAME - SocialLinks Widget
  Clean accessible social / external profile pills (100% static-safe).
-->
<script lang="ts">
  import { blockStyle } from '#lib/utils/block-style.js';
  import { safeLinkHref } from '#lib/utils/rich-text.js';

  interface SocialItem {
    platform?: string;
    label?: string;
    href?: string;
  }

  let {
    title = '',
    align = 'center',
    size = 'md',
    items = [] as SocialItem[],
    styles = {}
  }: {
    title?: string;
    align?: 'left' | 'center' | 'right';
    size?: 'sm' | 'md' | 'lg';
    items?: SocialItem[];
    styles?: Record<string, string>;
  } = $props();

  let inlineStyles = $derived(blockStyle(styles));
  let safeItems = $derived(
    (Array.isArray(items) ? items : [])
      .map((item) => ({
        label: item?.label?.trim() || item?.platform?.trim() || 'Lien',
        href: item?.href ? (safeLinkHref(item.href) ?? '') : ''
      }))
      .filter((item) => Boolean(item.href))
  );
</script>

<div class="lf-social align-{align} size-{size}" style={inlineStyles}>
  {#if title}
    <p class="lf-social-title">{title}</p>
  {/if}
  <nav class="lf-social-list" aria-label={title || 'Social links'}>
    {#each safeItems as item, idx (idx)}
      <a
        class="lf-social-pill"
        href={item.href}
        target={item.href.startsWith('http') ? '_blank' : undefined}
        rel={item.href.startsWith('http') ? 'noopener noreferrer' : undefined}
      >
        {item.label}
      </a>
    {/each}
  </nav>
</div>

<style>
  .lf-social {
    width: 100%;
    color: var(--site-text, #111111);
  }

  .lf-social-title {
    margin: 0 0 0.75rem;
    font-size: 0.85rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--site-muted, #64748b);
  }

  .align-center {
    text-align: center;
  }

  .align-right {
    text-align: right;
  }

  .lf-social-list {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
  }

  .align-center .lf-social-list {
    justify-content: center;
  }

  .align-right .lf-social-list {
    justify-content: flex-end;
  }

  .lf-social-pill {
    display: inline-flex;
    align-items: center;
    padding: 0.5rem 1rem;
    border: 1px solid var(--site-border, #e5e7eb);
    border-radius: 999px;
    color: var(--site-text, #111111);
    text-decoration: none;
    font-weight: 500;
    transition: border-color 150ms ease, background 150ms ease, color 150ms ease;
  }

  .lf-social-pill:hover {
    border-color: var(--site-primary, #111111);
    background: var(--site-primary, #111111);
    color: var(--site-on-primary, #ffffff);
  }

  .size-sm .lf-social-pill {
    padding: 0.35rem 0.75rem;
    font-size: 0.8rem;
  }

  .size-md .lf-social-pill {
    font-size: 0.9rem;
  }

  .size-lg .lf-social-pill {
    padding: 0.65rem 1.25rem;
    font-size: 1rem;
  }
</style>
