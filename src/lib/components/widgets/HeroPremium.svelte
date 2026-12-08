<!--
  LIGHTFRAME - HeroPremium widget
  Museum / editorial hero: generous whitespace, oversized light typography,
  optional full-bleed background image with overlay, discrete underline CTA.
  Explicit colors (public-page convention), no generic gradient.
-->
<script lang="ts">
  import { cssImageUrl, renderableHref } from '#lib/utils/safe-href.js';
  import { blockStyle } from '#lib/utils/block-style.js';
  let {
    label = '',
    title = 'Une vision.\nUn espace.',
    subtitle = '',
    align = 'left',
    backgroundImage = '',
    ctaText = '',
    ctaLink = '#',
    overlayGradient = '',
    showOverlay = true,
    styles = {}
  }: {
    label?: string;
    title?: string;
    subtitle?: string;
    align?: string;
    backgroundImage?: string;
    ctaText?: string;
    ctaLink?: string;
    /** Custom CSS background for the photo scrim; empty keeps the editorial default gradients. */
    overlayGradient?: string;
    /** When false, no scrim on a photo background. */
    showOverlay?: boolean;
    styles?: Record<string, string>;
  } = $props();

  let inlineStyles = $derived(
    blockStyle(styles)
  );

  let titleLines = $derived(String(title ?? '').split('\n'));
  let hasImage = $derived(Boolean(backgroundImage));
  let alignClass = $derived(align === 'center' ? 'is-center' : 'is-left');
  // L'adresse part dans un attribut style : seule une adresse d'image admise, entre guillemets, y entre.
  let safeBackground = $derived(cssImageUrl(backgroundImage));
</script>

<section
  class="hero-premium {alignClass}"
  class:has-image={hasImage}
  style="{inlineStyles}{safeBackground ? `; background-image: ${safeBackground};` : ''}"
>
  {#if hasImage && showOverlay}
    <div
      class="hp-overlay"
      class:hp-overlay-custom={Boolean(overlayGradient.trim())}
      style={overlayGradient.trim() ? `background: ${overlayGradient.trim()};` : ''}
    ></div>
  {/if}

  <div class="hp-content">
    {#if label}
      <p class="hp-label" data-lf-text="label">{label}</p>
    {/if}

    <h1 class="hp-title" data-lf-text="title" data-lf-multiline>
      {#each titleLines as line, i}{line}{#if i < titleLines.length - 1}<br />{/if}{/each}
    </h1>

    {#if subtitle}
      <p class="hp-subtitle" data-lf-text="subtitle">{subtitle}</p>
    {/if}

    {#if ctaText}
      <a href={renderableHref(ctaLink)} class="hp-cta" data-lf-text="ctaText">{ctaText}</a>
    {/if}
  </div>
</section>

<style>
  .hero-premium {
    position: relative;
    display: flex;
    align-items: flex-end;
    min-height: 88vh;
    padding: 8rem 1.5rem 5rem;
    background-color: var(--site-bg, #ffffff);
    background-size: cover;
    background-position: center;
    color: var(--site-text, #171717);
    font-family: var(--site-font-body, inherit);
    overflow: hidden;
  }

  .hero-premium.has-image {
    color: #fafafa;
    align-items: center;
  }

  .hp-overlay:not(.hp-overlay-custom) {
    position: absolute;
    inset: 0;
    background:
      linear-gradient(to right, rgba(0, 0, 0, 0.45), rgba(0, 0, 0, 0.1) 55%, transparent),
      linear-gradient(to top, rgba(0, 0, 0, 0.6), rgba(0, 0, 0, 0.2) 60%, transparent);
  }

  .is-center .hp-overlay:not(.hp-overlay-custom) {
    background: linear-gradient(to top, rgba(0, 0, 0, 0.6), rgba(0, 0, 0, 0.35) 60%, rgba(0, 0, 0, 0.2));
  }

  .hp-overlay.hp-overlay-custom {
    position: absolute;
    inset: 0;
  }

  .hp-content {
    position: relative;
    z-index: 1;
    width: 100%;
    max-width: 1400px;
    margin: 0 auto;
  }

  .is-center .hp-content {
    text-align: center;
  }

  .hp-label {
    margin: 0 0 2rem;
    font-size: 0.8125rem;
    text-transform: uppercase;
    letter-spacing: 0.3em;
    color: currentColor;
    opacity: 0.55;
  }

  .hp-title {
    margin: 0;
    max-width: 60rem;
    font-size: clamp(3rem, 8vw, 7rem);
    font-weight: 300;
    line-height: 0.95;
    letter-spacing: -0.02em;
    font-family: var(--site-font-heading, inherit);
  }

  .is-center .hp-title {
    margin-left: auto;
    margin-right: auto;
  }

  .hp-subtitle {
    margin: 2.5rem 0 0;
    max-width: 30rem;
    font-size: 1.125rem;
    font-weight: 300;
    line-height: 1.6;
    opacity: 0.7;
  }

  .is-center .hp-subtitle {
    margin-left: auto;
    margin-right: auto;
  }

  .hp-cta {
    display: inline-block;
    margin-top: 2.5rem;
    padding-bottom: 0.25rem;
    border-bottom: 1px solid currentColor;
    font-size: 1rem;
    font-weight: 500;
    letter-spacing: -0.01em;
    color: currentColor;
    text-decoration: none;
    transition: opacity 0.2s ease;
  }

  .hp-cta:hover {
    opacity: 0.6;
  }

  @media (max-width: 640px) {
    .hero-premium {
      min-height: 80vh;
      padding: 6rem 1.25rem 3rem;
    }
  }
</style>
