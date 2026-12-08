<!--
  LIGHTFRAME - BlogList Widget
  Cartes des derniers articles publiés ; liste paginée sur /blog.
-->
<script lang="ts">
  import { blockStyle } from '#lib/utils/block-style.js';
  import { blogPageHref, paginationItems, type BlogPaging, type PublicPost } from '#lib/utils/blog.js';
  import { localHref, publicText, siteLocale } from '#lib/content-i18n/public-text.js';
  import { siteImages } from '#lib/utils/site-images.js';
  const image = siteImages();

  const locale = siteLocale();

  let {
    title = 'Latest Posts',
    count = 3,
    columns = 3,
    showExcerpt = true,
    showImage = true,
    posts,
    paging = null,
    preview = false,
    styles = {}
  }: {
    title?: string;
    count?: number;
    columns?: number;
    showExcerpt?: boolean;
    showImage?: boolean;
    /** Absent dans l'éditeur, où les articles ne sont pas chargés. */
    posts?: PublicPost[];
    paging?: BlogPaging | null;
    preview?: boolean;
    styles?: Record<string, string>;
  } = $props();

  let inlineStyles = $derived(
    blockStyle(styles)
  );

  let visible = $derived(paging ? (posts ?? []) : (posts ?? []).slice(0, Math.max(1, count)));
  let placeholder = $derived(posts === undefined || (preview && visible.length === 0));
  let safeColumns = $derived(Math.max(1, Math.min(columns, 6)));
  let pages = $derived(paging && paging.pageCount > 1 ? paginationItems(paging.page, paging.pageCount) : []);
</script>

{#if visible.length || placeholder}
  <div
    class="blog-list"
    style="{inlineStyles}; --blog-cols: {safeColumns};"
  >
    {#if title}
      <h2 class="blog-list-title" data-lf-text="title">{title}</h2>
    {/if}
    {#if visible.length}
      <div class="blog-list-grid">
        {#each visible as post (post.id)}
          <article class="blog-card">
            <a class="blog-card-link" href={post.url}>
              {#if showImage && post.image}
                <div class="blog-card-media">
                  <img src={post.image} alt="" class="blog-card-img" loading="lazy" {...image(post.image, `(max-width: 768px) 100vw, ${Math.ceil(100 / Math.max(1, columns))}vw`)} />
                </div>
              {/if}
              <div class="blog-card-body">
                <time class="blog-card-date" datetime={post.dateIso}>{post.dateLabel}</time>
                <h3 class="blog-card-title">{post.title}</h3>
                {#if showExcerpt && post.summary}
                  <p class="blog-card-excerpt">{post.summary}</p>
                {/if}
              </div>
            </a>
          </article>
        {/each}
      </div>
    {:else}
      <p class="blog-list-empty">{publicText(locale().lang, 'postsEmpty')}</p>
    {/if}
    {#if paging && pages.length}
      <nav class="blog-pagination" aria-label={publicText(locale().lang, 'pagination')}>
        {#each pages as item, index (index)}
          {#if item === 'gap'}
            <span class="blog-pagination-gap" aria-hidden="true">…</span>
          {:else if item === paging.page}
            <span class="blog-pagination-current" aria-current="page">{item}</span>
          {:else}
            <a class="blog-pagination-link" href={localHref(locale(), blogPageHref(item))}>{item}</a>
          {/if}
        {/each}
      </nav>
    {/if}
  </div>
{/if}

<style>
  .blog-list {
    width: 100%;
  }

  .blog-list-title {
    margin: 0 0 1.25rem 0;
    font-size: 1.75rem;
    font-weight: 700;
    letter-spacing: -0.02em;
    line-height: 1.2;
    color: inherit;
  }

  .blog-list-grid {
    display: grid;
    grid-template-columns: repeat(var(--blog-cols, 3), minmax(0, 1fr));
    gap: var(--lf-card-gap, 1.5rem);
    max-width: var(--lf-card-grid-max-width, none);
  }

  @media (max-width: 768px) {
    .blog-list-grid {
      grid-template-columns: 1fr;
    }
  }

  .blog-list-empty {
    margin: 0;
    padding: 2.5rem 1.5rem;
    border: 1px dashed rgba(0, 0, 0, 0.18);
    border-radius: 12px;
    text-align: center;
    font-size: 0.9375rem;
    color: #6b7280;
  }

  .blog-pagination {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 0.5rem;
    margin-top: 2.5rem;
  }

  .blog-pagination-link,
  .blog-pagination-current,
  .blog-pagination-gap {
    min-width: 2.5rem;
    height: 2.5rem;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 999px;
    font-size: 0.9375rem;
    font-weight: 600;
  }

  .blog-pagination-link {
    color: inherit;
    text-decoration: none;
    border: 1px solid rgba(0, 0, 0, 0.12);
  }

  .blog-pagination-link:hover {
    border-color: currentColor;
  }

  .blog-pagination-current {
    background: #111827;
    color: #fff;
  }

  .blog-pagination-gap {
    color: #6b7280;
  }

  .blog-card-link {
    display: flex;
    flex-direction: column;
    flex: 1;
    color: inherit;
    text-decoration: none;
  }

  .blog-card-link:hover .blog-card-title {
    text-decoration: underline;
    text-underline-offset: 0.2em;
  }

  .blog-card-link:focus-visible {
    outline: 2px solid currentColor;
    outline-offset: 2px;
  }

  .blog-card {
    border: var(--lf-card-border, 1px solid rgba(0, 0, 0, 0.06));
    border-radius: var(--lf-card-radius, 12px);
    overflow: hidden;
    background: var(--lf-card-bg, #fafafa);
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .blog-card-media {
    aspect-ratio: var(--lf-card-media-ratio, 16 / 10);
    overflow: hidden;
    background: var(--lf-card-media-bg, #e5e7eb);
  }

  .blog-card-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .blog-card-body {
    padding: var(--lf-card-padding, 1.25rem 1.25rem 1.5rem);
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    flex: 1;
    min-width: 0;
  }

  .blog-card-date {
    font-size: 0.75rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--lf-card-date-color, #6b7280);
  }

  .blog-card-title {
    margin: 0;
    font-family: var(--lf-card-title-font, inherit);
    font-size: var(--lf-card-title-size, 1.125rem);
    font-weight: 700;
    line-height: 1.3;
    letter-spacing: -0.01em;
    color: var(--lf-card-title-color, #111827);
  }

  .blog-card-excerpt {
    margin: 0;
    font-size: 0.9375rem;
    line-height: 1.65;
    color: #4b5563;
  }
</style>
