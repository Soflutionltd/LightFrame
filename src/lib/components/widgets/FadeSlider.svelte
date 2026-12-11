<!--
  LIGHTFRAME — FadeSlider widget (STATIC_SAFE)
  Diaporama d'images en fondu enchaîné piloté par `site-runtime` (0 hydratation Svelte).
-->
<script lang="ts">
  import { blockStyle } from '#lib/utils/block-style.js';
  import { publicText, siteLocale } from '#lib/content-i18n/public-text.js';
  import { siteImages } from '#lib/utils/site-images.js';

  const image = siteImages();
  const locale = siteLocale();

  type SlideImage = { src: string; alt?: string };

  let {
    images = [] as SlideImage[],
    intervalMs = 4500,
    aspectRatio = '16 / 9',
    borderRadius = '0px',
    objectFit = 'cover',
    styles = {}
  }: {
    images?: SlideImage[] | string;
    intervalMs?: number;
    aspectRatio?: string;
    borderRadius?: string;
    objectFit?: 'cover' | 'contain';
    styles?: Record<string, string>;
  } = $props();

  let inlineStyles = $derived(blockStyle(styles));
  let safeInterval = $derived(Math.max(1500, Math.min(30000, Number(intervalMs) || 4500)));

  let slides = $derived.by(() => {
    if (Array.isArray(images)) return images.filter((item) => item && typeof item.src === 'string' && item.src.trim() !== '');
    if (typeof images === 'string') {
      try {
        const parsed = JSON.parse(images) as unknown;
        return Array.isArray(parsed)
          ? (parsed as SlideImage[]).filter((item) => item && typeof item.src === 'string' && item.src.trim() !== '')
          : [];
      } catch {
        return [];
      }
    }
    return [];
  });
</script>

<div
  class="lf-fade-slider"
  data-lf-fade-slider
  data-lf-interval={safeInterval}
  style="{inlineStyles}; --lf-slider-ratio: {aspectRatio}; --lf-slider-radius: {borderRadius}; --lf-slider-fit: {objectFit};"
>
  {#if slides.length === 0}
    <p class="lf-fade-empty">{publicText(locale().lang, 'galleryEmpty')}</p>
  {:else}
    <div class="lf-fade-stage">
      {#each slides as slide, index (slide.src + index)}
        <img
          src={slide.src}
          alt={slide.alt ?? ''}
          class="lf-fade-slide"
          class:is-active={index === 0}
          loading={index === 0 ? 'eager' : 'lazy'}
          {...image(slide.src, '100vw')}
        />
      {/each}
    </div>
  {/if}
</div>

<style>
  .lf-fade-slider {
    width: 100%;
  }

  .lf-fade-stage {
    position: relative;
    width: 100%;
    aspect-ratio: var(--lf-slider-ratio, 16 / 9);
    border-radius: var(--lf-slider-radius, 0px);
    overflow: hidden;
  }

  .lf-fade-slide {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: var(--lf-slider-fit, cover);
    opacity: 0;
    transition: opacity 0.9s ease;
    pointer-events: none;
  }

  .lf-fade-slide.is-active {
    opacity: 1;
    pointer-events: auto;
  }

  .lf-fade-empty {
    margin: 0;
    padding: 2rem;
    text-align: center;
    color: #6b7280;
    border: 1px dashed var(--site-border, #e5e7eb);
  }
</style>
