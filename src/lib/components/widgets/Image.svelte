<!--
  LIGHTFRAME - Image Widget
  Image element with styling options
-->
<script lang="ts">
  import { blockStyle } from '#lib/utils/block-style.js';
  import { publicText, siteLocale } from '#lib/content-i18n/public-text.js';
  import { siteImages } from '#lib/utils/site-images.js';
  import { renderableHref } from '#lib/utils/safe-href.js';
  const image = siteImages();

  const locale = siteLocale();
  let {
    src = '',
    alt = '',
    link = '',
    styles = {}
  }: {
    src?: string;
    alt?: string;
    /** Adresse ouverte au clic sur l'image ; vide = image seule. */
    link?: string;
    styles?: Record<string, string>;
  } = $props();

  let inlineStyles = $derived(
    blockStyle(styles)
  );

  let hasImage = $derived(src && src.length > 0);
</script>

{#if hasImage && link}
  <a href={renderableHref(link)} class="image-link">
    <img
      {src}
      {alt}
      class="image"
      style={inlineStyles}
      loading="lazy"
      {...image(src, '100vw')}
    />
  </a>
{:else if hasImage}
  <img
    {src}
    {alt}
    class="image"
    style={inlineStyles}
    loading="lazy"
    {...image(src, '100vw')}
  />
{:else}
  <div class="placeholder" style={inlineStyles}>
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="48"
      height="48"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
      <circle cx="9" cy="9" r="2" />
      <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
    </svg>
    <span>{publicText(locale().lang, 'addImage')}</span>
  </div>
{/if}

<style>
  .image-link {
    display: block;
  }

  .image-link:focus-visible {
    outline: 2px solid var(--site-accent, currentColor);
    outline-offset: 2px;
  }

  .image {
    display: block;
    max-width: 100%;
    height: auto;
    object-fit: cover;
  }

  .placeholder {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    min-height: 200px;
    background: linear-gradient(135deg, #f3f4f6 0%, #e5e7eb 100%);
    border: 2px dashed #d1d5db;
    border-radius: 8px;
    color: #9ca3af;
    font-size: 14px;
  }
</style>
