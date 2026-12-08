<!--
  LIGHTFRAME - SiteSearch Widget
  Champ de recherche du site ; sur la page /search, affiche aussi les résultats.
-->
<script lang="ts">
  import { blockStyle } from '#lib/utils/block-style.js';
  import { localHref, publicText, siteLocale } from '#lib/content-i18n/public-text.js';
  import type { SearchView } from '#lib/utils/search.js';

  const locale = siteLocale();

  let {
    title = '',
    placeholder = '',
    buttonText = '',
    search = null,
    styles = {}
  }: {
    title?: string;
    /** Vide : le texte par défaut, dans la langue de la page. */
    placeholder?: string;
    buttonText?: string;
    /** Recherche lancée (page /search) ; null ailleurs. */
    search?: SearchView | null;
    styles?: Record<string, string>;
  } = $props();

  const fieldId = $props.id();
  let lang = $derived(locale().lang);
  let inlineStyles = $derived(blockStyle(styles));
  let summary = $derived.by(() => {
    if (!search || !search.query) return '';
    if (search.tooShort) return publicText(lang, 'searchHint');
    const count = search.results.length;
    if (count === 0) return publicText(lang, 'searchNone', { q: search.query });
    return count === 1
      ? publicText(lang, 'searchOne', { q: search.query })
      : publicText(lang, 'searchMany', { n: count, q: search.query });
  });
</script>

<div class="site-search" style={inlineStyles}>
  {#if title}
    <h2 class="site-search-title" data-lf-text="title">{title}</h2>
  {/if}
  <form class="site-search-form" role="search" method="get" action={localHref(locale(), '/search')}>
    <label class="site-search-label" for={fieldId}>{placeholder || publicText(lang, 'searchPlaceholder')}</label>
    <input
      id={fieldId}
      class="site-search-input"
      type="search"
      name="q"
      value={search?.query ?? ''}
      placeholder={placeholder || publicText(lang, 'searchPlaceholder')}
      maxlength="100"
      autocomplete="off"
      required
      minlength="2"
    />
    <button class="site-search-button" type="submit">{buttonText || publicText(lang, 'search')}</button>
  </form>

  {#if summary}
    <p class="site-search-summary" role="status">{summary}</p>
  {/if}
  {#if search && search.results.length > 0}
    <ol class="site-search-results">
      {#each search.results as result, index (index)}
        <li class="site-search-result">
          <p class="site-search-meta">
            {publicText(lang, result.kind === 'post' ? 'kindPost' : 'kindPage')}{#if result.dateLabel}<span class="site-search-sep" aria-hidden="true">·</span>{result.dateLabel}{/if}
          </p>
          <h3 class="site-search-result-title"><a href={result.url}>{result.title}</a></h3>
          {#if result.snippet}
            <p class="site-search-snippet">{result.snippet}</p>
          {/if}
        </li>
      {/each}
    </ol>
  {/if}
</div>

<style>
  .site-search {
    width: 100%;
  }

  .site-search-title {
    margin: 0 0 1rem;
    font-size: 1.75rem;
    font-weight: 700;
    letter-spacing: -0.02em;
    line-height: 1.2;
    color: inherit;
  }

  .site-search-form {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .site-search-label {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .site-search-input {
    flex: 1 1 14rem;
    min-width: 0;
    min-height: 2.75rem;
    padding: 0.625rem 0.875rem;
    border: 1px solid color-mix(in srgb, currentColor 22%, transparent);
    border-radius: var(--site-radius, 10px);
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 1rem;
  }

  .site-search-input:focus-visible,
  .site-search-button:focus-visible,
  .site-search-result-title a:focus-visible {
    outline: 2px solid currentColor;
    outline-offset: 2px;
  }

  .site-search-button {
    min-height: 2.75rem;
    padding: 0.625rem 1.25rem;
    border: 0;
    border-radius: var(--site-radius, 10px);
    background: var(--site-primary, #111827);
    color: var(--site-bg, #ffffff);
    font: inherit;
    font-size: 0.9375rem;
    font-weight: 600;
    cursor: pointer;
  }

  .site-search-summary {
    margin: 1.5rem 0 0;
    font-size: 0.9375rem;
    color: var(--site-muted, #6b7280);
  }

  .site-search-results {
    margin: 1rem 0 0;
    padding: 0;
    list-style: none;
  }

  .site-search-result {
    padding: 1.25rem 0;
    border-top: 1px solid color-mix(in srgb, currentColor 12%, transparent);
  }

  .site-search-meta {
    margin: 0 0 0.25rem;
    font-size: 0.8125rem;
    color: var(--site-muted, #6b7280);
  }

  .site-search-sep {
    margin: 0 0.4em;
  }

  .site-search-result-title {
    margin: 0;
    font-size: 1.125rem;
    font-weight: 600;
    line-height: 1.35;
  }

  .site-search-result-title a {
    color: inherit;
    text-decoration: none;
  }

  .site-search-result-title a:hover {
    text-decoration: underline;
    text-underline-offset: 0.2em;
  }

  .site-search-snippet {
    margin: 0.375rem 0 0;
    font-size: 0.9375rem;
    line-height: 1.6;
    color: var(--site-muted, #4b5563);
  }
</style>
