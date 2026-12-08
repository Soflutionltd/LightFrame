<!--
  LIGHTFRAME - BlogPost Widget
  Single post layout for CMS pages
-->
<script lang="ts">
  import { blockStyle } from '#lib/utils/block-style.js';
  import { isRichDocEmpty, renderRichText, type RichDoc } from '#lib/utils/rich-text.js';
  import { siteImages } from '#lib/utils/site-images.js';
  const image = siteImages();

  let {
    title = '',
    content = '',
    contentDoc = null,
    author = '',
    date = '',
    dateTime = '',
    featuredImage = '',
    category = '',
    styles = {}
  }: {
    title?: string;
    content?: string;
    /** Corps structuré de l'article ; il remplace `content` quand il existe. */
    contentDoc?: RichDoc | null;
    author?: string;
    date?: string;
    /** Date ISO de `date`, lue par les moteurs. */
    dateTime?: string;
    featuredImage?: string;
    category?: string;
    styles?: Record<string, string>;
  } = $props();

  let inlineStyles = $derived(
    blockStyle(styles)
  );
  // Le rendu repasse par le nettoyage du document : rien d'autre que les balises prévues n'en sort.
  let richHtml = $derived(contentDoc && !isRichDocEmpty(contentDoc) ? renderRichText(contentDoc) : '');
</script>

<article class="blog-post" style={inlineStyles}>
  {#if featuredImage}
    <div class="blog-post-hero">
      <img src={featuredImage} alt="" class="blog-post-hero-img" fetchpriority="high" {...image(featuredImage, '100vw')} />
      <div class="blog-post-hero-overlay"></div>
    </div>
  {/if}

  <div class="blog-post-inner">
    <header class="blog-post-header">
      {#if title}
        <h1 class="blog-post-title">{title}</h1>
      {/if}
      <div class="blog-post-meta">
        {#if author}
          <span class="blog-post-meta-item">{author}</span>
        {/if}
        {#if date}
          <time class="blog-post-meta-item" datetime={dateTime || undefined}>{date}</time>
        {/if}
        {#if category}
          <span class="blog-post-category">{category}</span>
        {/if}
      </div>
    </header>

    {#if richHtml}
      <div class="blog-post-content blog-post-rich">{@html richHtml}</div>
    {:else if content}
      <div class="blog-post-content">{content}</div>
    {/if}
  </div>
</article>

<style>
  .blog-post {
    width: 100%;
    max-width: var(--lf-post-width, 720px);
    margin: 0 auto;
  }

  .blog-post-hero {
    position: relative;
    max-width: var(--lf-post-hero-max-width, none);
    margin: 0 auto 2rem;
    border: var(--lf-post-hero-border, 0);
    border-radius: var(--lf-post-hero-radius, 12px);
    overflow: hidden;
    aspect-ratio: var(--lf-post-hero-ratio, 21 / 9);
    min-height: var(--lf-post-hero-min-height, 200px);
    padding: var(--lf-post-hero-padding, 0);
    background: var(--lf-post-hero-bg, #e5e7eb);
  }

  .blog-post-hero-img {
    width: 100%;
    height: 100%;
    object-fit: var(--lf-post-hero-fit, cover);
    display: block;
  }

  .blog-post-hero-overlay {
    position: absolute;
    inset: 0;
    background: linear-gradient(to top, rgba(0, 0, 0, 0.35), transparent 50%);
    opacity: var(--lf-post-hero-overlay-opacity, 1);
    pointer-events: none;
  }

  .blog-post-inner {
    padding: 0 0 2rem;
  }

  .blog-post-title {
    margin: 0 0 1rem 0;
    font-size: clamp(1.75rem, 4vw, 2.5rem);
    font-weight: 800;
    letter-spacing: -0.03em;
    line-height: 1.15;
    font-family: var(--lf-post-title-font, inherit);
    color: var(--lf-post-title-color, #111827);
  }

  .blog-post-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem 1.25rem;
    align-items: center;
    font-size: 0.875rem;
    color: var(--lf-post-meta-color, #6b7280);
  }

  .blog-post-meta-item {
    font-weight: 500;
  }

  .blog-post-category {
    padding: 0.25rem 0.65rem;
    border-radius: 999px;
    background: rgba(0, 0, 0, 0.06);
    font-weight: 600;
    font-size: 0.75rem;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #374151;
  }

  .blog-post-content {
    margin-top: 1.75rem;
    font-size: var(--lf-post-text-size, 1.0625rem);
    font-weight: var(--lf-post-text-weight, inherit);
    line-height: var(--lf-post-text-line-height, 1.75);
    color: var(--lf-post-text-color, #374151);
    white-space: pre-wrap;
    word-break: break-word;
  }

  .blog-post-rich {
    white-space: normal;
  }

  .blog-post-rich :global(:where(p, ul, ol, blockquote, pre, hr, img)) {
    margin: 0 0 1.25em;
  }

  .blog-post-rich :global(:where(h2, h3, h4)) {
    margin: 2em 0 0.6em;
    font-family: var(--lf-post-heading-font, inherit);
    color: var(--lf-post-heading-color, #111827);
    font-weight: var(--lf-post-heading-weight, 700);
    line-height: 1.25;
  }

  .blog-post-rich :global(h2) {
    font-size: var(--lf-post-h2-size, 1.6rem);
  }

  .blog-post-rich :global(h3) {
    font-size: var(--lf-post-h3-size, 1.3rem);
  }

  .blog-post-rich :global(h4) {
    font-size: 1.1rem;
  }

  .blog-post-rich :global(:where(ul, ol)) {
    padding-left: 1.5em;
  }

  .blog-post-rich :global(ul) {
    list-style: disc;
  }

  .blog-post-rich :global(ol) {
    list-style: decimal;
  }

  .blog-post-rich :global(li > p) {
    margin-bottom: 0.4em;
  }

  .blog-post-rich :global(a) {
    color: inherit;
    text-decoration: underline;
    text-underline-offset: 0.15em;
  }

  .blog-post-rich :global(blockquote) {
    padding-left: 1em;
    border-left: 3px solid #d1d5db;
    color: #4b5563;
    font-style: italic;
  }

  .blog-post-rich :global(code) {
    padding: 0.1em 0.35em;
    border-radius: 4px;
    background: rgba(0, 0, 0, 0.06);
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.9em;
  }

  .blog-post-rich :global(pre) {
    padding: 1em 1.25em;
    overflow-x: auto;
    border-radius: 10px;
    background: #111827;
    color: #f3f4f6;
    line-height: 1.6;
  }

  .blog-post-rich :global(pre code) {
    padding: 0;
    background: none;
    font-size: 0.875rem;
  }

  .blog-post-rich :global(img) {
    display: block;
    max-width: 100%;
    height: auto;
    border-radius: 10px;
  }

  .blog-post-rich :global(hr) {
    border: 0;
    border-top: 1px solid #e5e7eb;
  }

  .blog-post-rich :global(:last-child) {
    margin-bottom: 0;
  }
</style>
