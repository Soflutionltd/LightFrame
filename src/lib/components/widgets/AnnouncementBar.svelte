<!--
  LIGHTFRAME - AnnouncementBar Widget
  Compact top/inline announcement banner with optional CTA (100% static-safe).
-->
<script lang="ts">
  import { blockStyle } from '#lib/utils/block-style.js';
  import { safeLinkHref } from '#lib/utils/rich-text.js';

  let {
    text = '',
    ctaText = '',
    ctaLink = '',
    tone = 'primary',
    styles = {}
  }: {
    text?: string;
    ctaText?: string;
    ctaLink?: string;
    tone?: 'primary' | 'accent' | 'dark' | 'light';
    styles?: Record<string, string>;
  } = $props();

  let inlineStyles = $derived(blockStyle(styles));
  let href = $derived(ctaLink ? (safeLinkHref(ctaLink) ?? '') : '');
</script>

<div class="lf-announce tone-{tone}" style={inlineStyles} role="region" aria-label="Announcement">
  <span class="lf-announce-text">{text}</span>
  {#if ctaText && href}
    <a class="lf-announce-cta" {href}>{ctaText} →</a>
  {/if}
</div>

<style>
  .lf-announce {
    width: 100%;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 0.75rem;
    padding: 0.65rem 1.25rem;
    font-size: 0.875rem;
    line-height: 1.4;
    text-align: center;
  }

  .tone-primary {
    background: var(--site-primary, #111111);
    color: var(--site-on-primary, #ffffff);
  }

  .tone-accent {
    background: var(--site-accent, #2563eb);
    color: #ffffff;
  }

  .tone-dark {
    background: #111111;
    color: #ffffff;
  }

  .tone-light {
    background: var(--site-border, #f4f4f5);
    color: var(--site-text, #111111);
  }

  .lf-announce-cta {
    color: inherit;
    font-weight: 600;
    text-decoration: underline;
    text-underline-offset: 3px;
  }
</style>
