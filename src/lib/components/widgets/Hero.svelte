<!--
  LIGHTFRAME - Hero Widget
  Hero section with title, subtitle, and CTA button
-->
<script lang="ts">
  import { cssImageUrl, renderableHref } from '#lib/utils/safe-href.js';
  import { blockStyle } from '#lib/utils/block-style.js';
  let {
    title = 'Welcome to Lightframe',
    subtitle = 'Build beautiful websites without code',
    buttonText = 'Get Started',
    buttonLink = '#',
    backgroundImage = '',
    overlayOpacity = 0.4,
    overlayCss = '',
    showOverlay = true,
    styles = {}
  }: {
    title?: string;
    subtitle?: string;
    buttonText?: string;
    buttonLink?: string;
    backgroundImage?: string;
    /** 0–1 dark scrim on photo backgrounds; default matches the built-in overlay. */
    overlayOpacity?: number;
    /** Optional full CSS background for the overlay (overrides overlayOpacity). */
    overlayCss?: string;
    /** When false, no scrim even with a background image. */
    showOverlay?: boolean;
    styles?: Record<string, string>;
  } = $props();

  let inlineStyles = $derived(
    blockStyle(styles)
  );

  // L'adresse part dans un attribut style : seule une adresse d'image admise, entre guillemets, y entre.
  let safeBackground = $derived(cssImageUrl(backgroundImage));
  let bgImageStyle = $derived(
    safeBackground
      ? `background-image: ${safeBackground}; background-size: cover; background-position: center;`
      : ''
  );
  let overlayStyle = $derived.by(() => {
    if (overlayCss.trim()) return overlayCss.trim();
    const alpha = Math.min(1, Math.max(0, Number(overlayOpacity) || 0));
    return `rgba(0, 0, 0, ${alpha})`;
  });
</script>

<section class="hero" style="{inlineStyles}; {bgImageStyle}">
  {#if backgroundImage && showOverlay}
    <div class="hero-overlay" style="background: {overlayStyle};"></div>
  {/if}
  
  <div class="hero-content">
    <h1 class="hero-title" data-lf-text="title">{title}</h1>
    
    {#if subtitle}
      <p class="hero-subtitle" data-lf-text="subtitle">{subtitle}</p>
    {/if}
    
    {#if buttonText}
      <a href={renderableHref(buttonLink)} class="hero-button" data-lf-text="buttonText">
        {buttonText}
      </a>
    {/if}
  </div>
</section>

<style>
  .hero {
    position: relative;
    padding: 100px 40px;
    text-align: center;
    background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%);
    color: white;
    min-height: 400px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .hero-overlay {
    position: absolute;
    inset: 0;
    z-index: 0;
  }

  .hero-content {
    position: relative;
    z-index: 1;
    max-width: 800px;
    margin: 0 auto;
  }

  .hero-title {
    font-size: clamp(2.5rem, 5vw, 4rem);
    font-weight: 800;
    margin: 0 0 1rem 0;
    line-height: 1.1;
    letter-spacing: -0.02em;
  }

  .hero-subtitle {
    font-size: clamp(1.125rem, 2vw, 1.5rem);
    opacity: 0.9;
    margin: 0 0 2rem 0;
    max-width: 600px;
    margin-left: auto;
    margin-right: auto;
    line-height: 1.6;
  }

  .hero-button {
    display: inline-block;
    padding: 16px 32px;
    background: white;
    color: #6366f1;
    font-weight: 600;
    font-size: 1.125rem;
    border-radius: 10px;
    text-decoration: none;
    transition: all 0.2s ease;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.1);
  }

  .hero-button:hover {
    transform: translateY(-2px);
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.2);
  }
</style>
