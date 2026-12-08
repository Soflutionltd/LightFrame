<!--
  LIGHTFRAME - ArtworkGrid widget (premium, data-connected)
  Museum-style editorial grid of artworks. On the published site it receives the
  real `artworks` of the site; in the builder canvas it falls back to a curated
  demo set so the block is never empty.
-->
<script lang="ts">
  import { renderableHref } from '#lib/utils/safe-href.js';
  import { blockStyle } from '#lib/utils/block-style.js';
  import { localHref, publicText, siteLocale } from '#lib/content-i18n/public-text.js';
  import { siteImages } from '#lib/utils/site-images.js';
  const image = siteImages();

  const locale = siteLocale();
  import { slugify } from '#lib/utils/slug.js';

  type ArtworkItem = {
    title: string;
    artist?: string;
    medium?: string;
    year?: string;
    image?: string;
    status?: string;
    id?: string;
    slug?: string;
  };

  let {
    title = 'Sélection',
    columns = 2,
    artist = '',
    selection = '',
    limit = 0,
    layout = 'editorial',
    moreText = '',
    moreLink = '',
    artworks = [] as ArtworkItem[],
    detailBase = '/oeuvres',
    styles = {}
  }: {
    title?: string;
    columns?: number;
    /** N'affiche que les œuvres de cet artiste (comparaison sans accents ni casse). */
    artist?: string;
    /** Slugs d'œuvres (séparés par virgules ou retours à la ligne), affichées dans cet ordre. */
    selection?: string;
    /** Nombre maximal d'œuvres affichées (0 = toutes). */
    limit?: number;
    /** `editorial` : cadres 4/5 décalés ; `masonry` : proportions réelles des œuvres. */
    layout?: string;
    moreText?: string;
    moreLink?: string;
    artworks?: ArtworkItem[];
    /** Préfixe des fiches œuvre. Vide = grille non cliquable. */
    detailBase?: string;
    styles?: Record<string, string>;
  } = $props();

  /** Une œuvre n'est cliquable que si elle vient de la base (slug ou id). */
  function hrefFor(work: ArtworkItem): string | null {
    if (!detailBase) return null;
    const base = localHref(locale(), detailBase);
    const key = work.slug || work.id;
    return key ? `${base}/${key}` : null;
  }

  const DEMO: ArtworkItem[] = [
    { title: 'Œuvre 01', artist: "Nom de l'artiste", medium: 'Technique', year: '2025' },
    { title: 'Œuvre 02', artist: "Nom de l'artiste", medium: 'Technique', year: '2025' },
    { title: 'Œuvre 03', artist: "Nom de l'artiste", medium: 'Technique', year: '2025' },
    { title: 'Œuvre 04', artist: "Nom de l'artiste", medium: 'Technique', year: '2025' }
  ];

  let inlineStyles = $derived(
    blockStyle(styles)
  );

  /** Démo uniquement quand le site n'a aucune œuvre ; un filtre sans résultat n'affiche rien. */
  let items = $derived.by(() => {
    const real = Array.isArray(artworks) && artworks.length > 0;
    let list: ArtworkItem[] = real ? artworks : DEMO;
    const chosen = String(selection ?? '')
      .split(/[\s,]+/)
      .map((s) => s.replace(/^\/?(oeuvres\/)?/, '').replace(/\/+$/, ''))
      .filter(Boolean);
    if (real && chosen.length) {
      const bySlug = new Map(list.map((w) => [w.slug || w.id || '', w]));
      list = chosen.map((s) => bySlug.get(s)).filter((w): w is ArtworkItem => Boolean(w));
    }
    const artistKey = slugify(String(artist ?? ''));
    if (real && artistKey) list = list.filter((w) => slugify(w.artist ?? '') === artistKey);
    const max = Math.floor(Number(limit) || 0);
    return max > 0 ? list.slice(0, max) : list;
  });

  let safeColumns = $derived(Math.max(1, Math.min(Number(columns) || 2, 4)));
  let isMasonry = $derived(layout === 'masonry');

  function pad(n: number): string {
    return String(n).padStart(2, '0');
  }

  let artworkSizes = $derived(`(max-width: 640px) 100vw, (max-width: 1023px) 50vw, ${Math.ceil(100 / safeColumns)}vw`);
</script>

{#if items.length}
<section class="aw-grid" class:is-masonry={isMasonry} style="{inlineStyles}; --aw-cols: {safeColumns};">
  {#if title}
    <div class="aw-head">
      <h2 class="aw-title" data-lf-text="title">{title}</h2>
    </div>
  {/if}

  <div class="aw-items">
    {#snippet card(work: ArtworkItem, i: number)}
      <figure class="aw-fig">
        <div class="aw-frame">
          {#if work.image}
            <img src={work.image} alt={`${work.title} — ${work.artist ?? ''}`} loading="lazy" class="aw-img" {...image(work.image, artworkSizes)} />
          {:else}
            <div class="aw-placeholder"></div>
            <span class="aw-placeholder-title">{work.title}</span>
          {/if}
          <span class="aw-index">{pad(i + 1)}</span>
          {#if work.status === 'sold'}
            <span class="aw-sold">{publicText(locale().lang, 'soldShort')}</span>
          {/if}
        </div>
        <figcaption class="aw-caption">
          <div>
            <p class="aw-artist">{work.artist}</p>
            <p class="aw-work-title">{work.title}</p>
          </div>
          <p class="aw-meta">{work.medium}{#if work.medium && work.year}<br />{/if}{work.year}</p>
        </figcaption>
      </figure>
    {/snippet}

    {#each items as work, i (work.slug || work.id || work.title + i)}
      {@const href = hrefFor(work)}
      {#if href}
        <a class="aw-item aw-link" {href} aria-label={publicText(locale().lang, 'seeArtwork', { title: work.title })}>
          {@render card(work, i)}
        </a>
      {:else}
        <div class="aw-item">
          {@render card(work, i)}
        </div>
      {/if}
    {/each}
  </div>

  {#if moreText && moreLink}
    <div class="aw-more-row">
      <a class="aw-more" href={renderableHref(moreLink)}>
        <span data-lf-text="moreText">{moreText}</span>
        <span class="aw-more-arrow" aria-hidden="true">→</span>
      </a>
    </div>
  {/if}
</section>
{/if}

<style>
  .aw-grid {
    width: 100%;
    max-width: 1400px;
    margin: 0 auto;
    padding: 6rem 1.5rem;
    background: var(--site-bg, #ffffff);
    color: var(--site-text, #171717);
    font-family: var(--site-font-body, inherit);
  }

  .aw-head {
    margin-bottom: 4rem;
  }

  .aw-title {
    margin: 0;
    font-size: 0.8125rem;
    font-weight: 400;
    text-transform: uppercase;
    letter-spacing: 0.3em;
    color: var(--site-muted, #a3a3a3);
    font-family: var(--site-font-heading, inherit);
  }

  .aw-items {
    display: grid;
    grid-template-columns: repeat(var(--aw-cols, 2), minmax(0, 1fr));
    column-gap: 2rem;
    row-gap: 5rem;
  }

  .aw-item:nth-child(even) {
    margin-top: 6rem;
  }

  .aw-fig {
    margin: 0;
    container-type: inline-size;
  }

  .aw-link {
    display: block;
    color: inherit;
    text-decoration: none;
  }

  .aw-link:focus-visible {
    outline: 2px solid var(--site-accent, #171717);
    outline-offset: 6px;
  }

  .aw-frame {
    position: relative;
    aspect-ratio: 4 / 5;
    overflow: hidden;
    background: #f5f5f5;
    box-shadow: inset 0 0 0 1px rgba(23, 23, 23, 0.05);
  }

  .aw-img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    transition: transform 0.7s ease;
  }

  .aw-item:hover .aw-img {
    transform: scale(1.03);
  }

  .aw-placeholder {
    position: absolute;
    inset: 0;
    background: linear-gradient(135deg, #fafafa 0%, #f5f5f5 50%, #e5e5e5 100%);
    transition: transform 0.7s ease;
  }

  .aw-item:hover .aw-placeholder {
    transform: scale(1.03);
  }

  .aw-placeholder-title {
    position: absolute;
    left: 1.5rem;
    right: 1.5rem;
    bottom: 1.5rem;
    font-size: 1.25rem;
    font-weight: 300;
    letter-spacing: -0.01em;
    color: var(--site-muted, #737373);
  }

  .aw-index {
    position: absolute;
    top: 1.5rem;
    left: 1.5rem;
    font-size: 0.7rem;
    text-transform: uppercase;
    letter-spacing: 0.2em;
    color: var(--site-muted, #a3a3a3);
  }

  .aw-sold {
    position: absolute;
    top: 1.5rem;
    right: 1.5rem;
    padding: 0.25rem 0.75rem;
    border-radius: 999px;
    background: var(--site-text, rgba(23, 23, 23, 0.9));
    color: var(--site-bg, #fff);
    font-size: 0.65rem;
    text-transform: uppercase;
    letter-spacing: 0.15em;
  }

  .aw-caption {
    margin-top: 1.25rem;
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 1rem;
  }

  .aw-caption > div {
    min-width: 0;
  }

  .aw-artist {
    margin: 0;
    font-size: 1rem;
    font-weight: 500;
    letter-spacing: -0.01em;
    color: var(--site-text, #171717);
    font-family: var(--site-font-heading, inherit);
  }

  .aw-work-title {
    margin: 0.25rem 0 0;
    font-size: 0.875rem;
    color: var(--site-muted, #737373);
  }

  .aw-meta {
    margin: 0;
    flex-shrink: 0;
    max-width: 50%;
    overflow-wrap: break-word;
    text-align: right;
    font-size: 0.875rem;
    color: var(--site-muted, #a3a3a3);
  }

  /* Carte étroite : la technique passe sous le titre au lieu de l'écraser. */
  @container (max-width: 340px) {
    .aw-caption {
      flex-direction: column;
      gap: 0.5rem;
    }
    .aw-meta {
      max-width: none;
      text-align: left;
    }
  }

  /* Mosaïque : proportions réelles des œuvres, sans recadrage */
  .is-masonry .aw-items {
    display: block;
    columns: var(--aw-cols, 3);
    column-gap: 2rem;
  }

  .is-masonry .aw-item {
    break-inside: avoid;
    margin: 0 0 3.5rem;
  }

  .is-masonry .aw-item:nth-child(even) {
    margin-top: 0;
  }

  .is-masonry .aw-frame:has(.aw-img) {
    aspect-ratio: auto;
  }

  .is-masonry .aw-img {
    position: static;
    display: block;
    height: auto;
  }

  /* Les colonnes se lisent de haut en bas : une numérotation paraîtrait désordonnée. */
  .is-masonry .aw-index {
    display: none;
  }

  .aw-more-row {
    display: flex;
    justify-content: flex-end;
    margin-top: 4rem;
  }

  .aw-more {
    display: inline-flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.95rem 1.75rem;
    border: 1px solid var(--site-text, #171717);
    border-radius: 999px;
    font-size: 0.8125rem;
    font-weight: 500;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--site-text, #171717);
    text-decoration: none;
    transition: all 0.25s ease-out;
  }

  .aw-more:hover {
    background: var(--site-accent, #171717);
    border-color: var(--site-accent, #171717);
    color: #fff;
    transform: scale(1.02);
  }

  .aw-more:focus-visible {
    outline: 2px solid var(--site-accent, #171717);
    outline-offset: 4px;
  }

  .aw-more-arrow {
    transition: transform 0.25s ease-out;
  }

  .aw-more:hover .aw-more-arrow {
    transform: translateX(4px);
  }

  @media (max-width: 640px) {
    .aw-items {
      grid-template-columns: 1fr;
    }
    .aw-item:nth-child(even) {
      margin-top: 0;
    }
    .is-masonry .aw-items {
      columns: 1;
    }
  }

  @media (min-width: 641px) and (max-width: 1023px) {
    .is-masonry .aw-items {
      columns: 2;
    }
  }
</style>
