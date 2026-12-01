<!--
  LIGHTFRAME - CatalogueArtwork widget
  Fiche d'œuvre éditorial pour un catalogue de galerie :
  visuel + métadonnées (titre, année, technique, support, dimensions, prix, leasing).
  Deux présentations : « card » (vignette, pour une grille) et « notice » (l'œuvre entière sur
  son carton, la notice à côté, le prix en grand). Le bouton de demande ouvre le formulaire
  avec l'œuvre déjà inscrite.
  Couleurs/typo pilotées par les variables de thème du site.
-->
<script lang="ts">
  import { blockStyle } from '#lib/utils/block-style.js';
  import { publicText, siteLocale } from '#lib/content-i18n/public-text.js';
  import { inquiryHref } from '#lib/utils/inquiry-subject.js';
  import { renderableHref } from '#lib/utils/safe-href.js';
  import { siteImages } from '#lib/utils/site-images.js';
  const sized = siteImages();

  const locale = siteLocale();
  let {
    image = '',
    title = '',
    year = '',
    technique = '',
    support = '',
    dimensions = '',
    price = '',
    leasing = '',
    reference = '',
    artist = '',
    layout = 'card',
    imageSide = 'left',
    askButton = false,
    askPage = '',
    styles = {}
  }: {
    image?: string;
    title?: string;
    year?: string;
    technique?: string;
    support?: string;
    dimensions?: string;
    price?: string;
    leasing?: string;
    /** Numéro de l'œuvre dans le catalogue. */
    reference?: string;
    /** Nom de l'artiste, repris dans la demande. */
    artist?: string;
    layout?: 'card' | 'notice';
    imageSide?: 'left' | 'right';
    askButton?: boolean;
    /** Page qui porte le formulaire de demande ; vide : la page courante. */
    askPage?: string;
    styles?: Record<string, string>;
  } = $props();

  let inlineStyles = $derived(
    blockStyle(styles)
  );

  let hasImage = $derived(Boolean(image));
  let lang = $derived(locale().lang);
  // Ce que la galerie lira : assez pour distinguer deux œuvres de même titre et de même format.
  let askSubject = $derived(
    [artist, reference ? publicText(lang, 'artworkNumberInline', { n: reference }) : '', title, year, dimensions].filter(Boolean).join(', ')
  );
  let askHref = $derived(askButton && askSubject ? renderableHref(inquiryHref(askPage, askSubject)) : null);
  let rows = $derived(
    [
      [publicText(locale().lang, 'technique'), technique],
      [publicText(locale().lang, 'support'), support],
      [publicText(locale().lang, 'dimensions'), dimensions],
      [publicText(locale().lang, 'year'), year]
    ].filter(([, v]) => Boolean(v)) as Array<[string, string]>
  );
</script>

{#if layout === 'notice'}
  <article class="cat-notice" class:is-flipped={imageSide === 'right'} style={inlineStyles}>
    <div class="cat-plate">
      {#if hasImage}
        <img src={image} alt={title} loading="lazy" {...sized(image, '(max-width: 899px) 100vw, 50vw')} />
      {:else}
        <div class="cat-ph">
          <span>{title || publicText(lang, 'artwork')}</span>
        </div>
      {/if}
    </div>

    <div class="cat-text">
      {#if title}
        <h3 class="cat-name">{title}</h3>
      {/if}
      {#if reference}
        <p class="cat-label">{publicText(lang, 'artworkNumber', { n: reference })}</p>
      {/if}

      {#if year || technique || support || dimensions}
        <p class="cat-details">
          {#each [year, [technique, support].filter(Boolean).join(', '), dimensions].filter(Boolean) as line, index (index)}
            {#if index > 0}<br />{/if}{line}
          {/each}
        </p>
      {/if}

      {#if price || leasing}
        <dl class="cat-figures">
          {#if price}
            <dt class="cat-label">{publicText(lang, 'price')}</dt>
            <dd class="cat-amount">{price}</dd>
          {/if}
          {#if leasing}
            <dt class="cat-label">{publicText(lang, 'leasing')}</dt>
            <dd>{leasing}</dd>
          {/if}
        </dl>
      {/if}

      {#if askHref}
        <a class="cat-ask" href={askHref}>{publicText(lang, 'askArtwork')}</a>
      {/if}
    </div>
  </article>
{:else}
  <article class="cat-art" style={inlineStyles}>
    <div class="cat-frame">
      {#if hasImage}
        <img src={image} alt={title} loading="lazy" {...sized(image, '(max-width: 640px) 100vw, 34vw')} />
      {:else}
        <div class="cat-ph">
          <span>{title || publicText(lang, 'artwork')}</span>
        </div>
      {/if}
    </div>

    <div class="cat-body">
      {#if reference}
        <p class="cat-label">{publicText(lang, 'artworkNumber', { n: reference })}</p>
      {/if}
      {#if title}
        <h3 class="cat-title">{title}</h3>
      {/if}

      {#if rows.length}
        <dl class="cat-meta">
          {#each rows as [label, value] (label)}
            <div class="cat-row">
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          {/each}
        </dl>
      {/if}

      {#if price}
        <p class="cat-price">{price}</p>
      {/if}
      {#if leasing}
        <p class="cat-leasing">{publicText(lang, 'leasing')} · {leasing}</p>
      {/if}
      {#if askHref}
        <a class="cat-ask cat-ask-small" href={askHref}>{publicText(lang, 'askArtwork')}</a>
      {/if}
    </div>
  </article>
{/if}

<style>
  .cat-art {
    display: flex;
    flex-direction: column;
  }

  .cat-frame {
    position: relative;
    width: 100%;
    aspect-ratio: 3 / 4;
    overflow: hidden;
    background: color-mix(in srgb, var(--site-text, #1a1a1a) 5%, transparent);
    border: 1px solid var(--site-border, #e7e2da);
  }

  .cat-frame img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .cat-ph {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    padding: 1.5rem;
    text-align: center;
  }
  .cat-ph span {
    font-family: var(--site-font-heading, inherit);
    font-size: 0.95rem;
    letter-spacing: 0.18em;
    text-transform: uppercase;
    color: color-mix(in srgb, var(--site-text, #1a1a1a) 45%, transparent);
  }

  .cat-body {
    padding-top: 1.1rem;
  }

  .cat-title {
    margin: 0 0 0.85rem;
    font-family: var(--site-font-heading, inherit);
    font-size: 1.15rem;
    font-weight: 500;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--site-text, #1a1a1a);
  }

  .cat-meta {
    margin: 0 0 0.9rem;
    display: grid;
    gap: 0.2rem;
  }
  .cat-row {
    display: flex;
    gap: 0.5rem;
    font-size: 0.85rem;
    line-height: 1.5;
  }
  .cat-row dt {
    flex: 0 0 5.5rem;
    color: color-mix(in srgb, var(--site-text, #1a1a1a) 50%, transparent);
  }
  .cat-row dd {
    margin: 0;
    color: var(--site-text, #1a1a1a);
  }

  .cat-price {
    margin: 0;
    font-size: 1rem;
    font-weight: 600;
    letter-spacing: 0.01em;
    color: var(--site-text, #1a1a1a);
  }

  .cat-leasing {
    margin: 0.25rem 0 0;
    font-size: 0.8rem;
    letter-spacing: 0.04em;
    color: var(--site-accent, #b45309);
  }

  /* Libellé en petites capitales : numéro, « Prix », « Leasing ». */
  .cat-label {
    margin: 0;
    font-size: 0.75rem;
    font-weight: 500;
    line-height: 1.4;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: color-mix(in srgb, var(--site-text, #1a1a1a) 62%, transparent);
  }

  .cat-body > .cat-label {
    margin-bottom: 0.35rem;
  }

  .cat-ask {
    display: inline-block;
    align-self: flex-start;
    padding: 1rem 1.75rem;
    border: 1px solid var(--site-text, #1a1a1a);
    border-radius: var(--site-radius, 0);
    background: var(--site-text, #1a1a1a);
    color: var(--site-bg, #ffffff);
    font-size: 0.8125rem;
    font-weight: 500;
    line-height: 1;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    text-decoration: none;
    transition:
      background 0.2s ease-out,
      color 0.2s ease-out;
  }

  .cat-ask:hover {
    background: var(--site-bg, #ffffff);
    color: var(--site-text, #1a1a1a);
  }

  .cat-ask:focus-visible {
    outline: 2px solid var(--site-text, #1a1a1a);
    outline-offset: 3px;
  }

  .cat-ask-small {
    margin-top: 0.9rem;
    padding: 0.75rem 1.1rem;
    font-size: 0.75rem;
  }

  /* Notice : l'œuvre entière sur son carton, la notice à côté. */
  .cat-notice {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    border-bottom: 1px solid var(--site-text, #1a1a1a);
  }

  .cat-plate {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 16rem;
    padding: clamp(1.1rem, 3.4vw, 3.5rem);
    overflow: clip;
    background: color-mix(in srgb, var(--site-text, #1a1a1a) 10%, var(--site-bg, #ffffff));
  }

  .cat-plate img {
    display: block;
    /* Élément flexible : sans largeur minimale nulle, une image large déborderait du carton. */
    min-width: 0;
    max-width: 100%;
    max-height: 58vh;
    object-fit: contain;
    width: auto;
    height: auto;
    box-shadow: 0 8px 20px color-mix(in srgb, var(--site-text, #1a1a1a) 20%, transparent);
  }

  .cat-text {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 1.25rem;
    padding: clamp(1.4rem, 3.6vw, 4rem);
  }

  .cat-name {
    margin: 0;
    font-family: var(--site-font-heading, inherit);
    font-size: clamp(2.2rem, 4.4vw, 3.8rem);
    font-weight: 400;
    font-style: italic;
    line-height: 1;
    letter-spacing: -0.015em;
    color: var(--site-text, #1a1a1a);
  }

  .cat-name + .cat-label {
    margin-top: -0.6rem;
  }

  .cat-details {
    margin: 0;
    font-size: 1.1875rem;
    line-height: 1.55;
    color: var(--site-text, #1a1a1a);
  }

  .cat-figures {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.5rem 1.5rem;
    align-items: baseline;
    margin: 0;
    font-variant-numeric: tabular-nums lining-nums;
  }

  .cat-figures dd {
    margin: 0;
    font-size: 1.375rem;
    color: var(--site-text, #1a1a1a);
  }

  .cat-figures .cat-amount {
    font-family: var(--site-font-heading, inherit);
    font-size: clamp(2.1rem, 3.8vw, 3.4rem);
    line-height: 1;
  }

  @media (min-width: 900px) {
    .cat-notice {
      grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr);
    }

    .cat-notice.is-flipped .cat-plate {
      order: 2;
    }

    .cat-plate img {
      max-height: 64vh;
      box-shadow: 0 18px 40px color-mix(in srgb, var(--site-text, #1a1a1a) 22%, transparent);
    }
  }
</style>
