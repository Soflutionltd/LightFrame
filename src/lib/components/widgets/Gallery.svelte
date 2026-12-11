<!--
  LIGHTFRAME - Gallery widget (masonry-style columns)
-->
<script lang="ts">
  import { blockStyle } from '#lib/utils/block-style.js';
  import { publicText, siteLocale } from '#lib/content-i18n/public-text.js';
  import { siteImages } from '#lib/utils/site-images.js';
  const image = siteImages();

  const locale = siteLocale();
  type GalleryImage = { src: string; alt: string };

  let {
    images = [] as GalleryImage[],
    columns = 3,
    gap = '8px',
    layout = 'masonry',
    borderRadius = '10px',
    aspectRatio = '',
    styles = {}
  }: {
    images?: GalleryImage[];
    columns?: number;
    gap?: string;
    layout?: 'masonry' | 'grid';
    borderRadius?: string;
    aspectRatio?: string;
    styles?: Record<string, string>;
  } = $props();

  let inlineStyles = $derived(
    blockStyle(styles)
  );

  let safeColumns = $derived(Math.max(1, Math.min(columns, 6)));

  let normalizedImages = $derived.by(() => {
    const raw = images;
    if (Array.isArray(raw)) return raw;
    if (typeof raw === 'string') {
      try {
        const parsed = JSON.parse(raw) as unknown;
        return Array.isArray(parsed) ? (parsed as GalleryImage[]) : [];
      } catch {
        return [];
      }
    }
    return [];
  });
</script>

<div
  class="gallery"
  style="{inlineStyles}; --gallery-cols: {safeColumns}; --gallery-gap: {gap}; --gallery-radius: {borderRadius}; --gallery-ratio: {aspectRatio || 'auto'};"
>
  {#if normalizedImages.length === 0}
    <p class="gallery-empty">{publicText(locale().lang, 'galleryEmpty')}</p>
  {:else}
    <div class={layout === 'grid' ? 'gallery-grid' : 'gallery-masonry'}>
      {#each normalizedImages as img, i (img.src + i)}
        <figure class="gallery-item" class:has-ratio={Boolean(aspectRatio)}>
          <img src={img.src} alt={img.alt ?? ''} class="gallery-img" loading="lazy" {...image(img.src, `(max-width: 640px) 100vw, ${Math.ceil(100 / Math.max(1, columns))}vw`)} />
        </figure>
      {/each}
    </div>
  {/if}
</div>

<style>
  .gallery {
    width: 100%;
  }

  .gallery-empty {
    margin: 0;
    font-size: 0.9375rem;
    color: #6b7280;
  }

  .gallery-masonry {
    column-count: var(--gallery-cols, 3);
    column-gap: var(--gallery-gap, 8px);
  }

  .gallery-grid {
    display: grid;
    grid-template-columns: repeat(var(--gallery-cols, 3), minmax(0, 1fr));
    gap: var(--gallery-gap, 8px);
  }

  @media (max-width: 640px) {
    .gallery-masonry {
      column-count: 1;
    }

    .gallery-grid {
      grid-template-columns: repeat(min(var(--gallery-cols, 2), 2), minmax(0, 1fr));
    }
  }

  .gallery-item {
    margin: 0 0 var(--gallery-gap, 8px);
    break-inside: avoid;
    border-radius: var(--gallery-radius, 10px);
    overflow: hidden;
    background: #f3f4f6;
  }

  .gallery-grid .gallery-item {
    margin: 0;
  }

  .gallery-item.has-ratio {
    aspect-ratio: var(--gallery-ratio);
  }

  .gallery-img {
    width: 100%;
    height: auto;
    display: block;
  }

  .gallery-item.has-ratio .gallery-img {
    height: 100%;
    object-fit: cover;
  }
</style>
