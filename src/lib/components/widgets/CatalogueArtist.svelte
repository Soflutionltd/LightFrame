<!--
  LIGHTFRAME - CatalogueArtist widget
  En-tête d'un artiste du catalogue : numéro (chiffre romain), nom,
  ligne d'origine (année, ville, pays) et biographie multi-paragraphes.
  La biographie se découpe en paragraphes sur les retours à la ligne.
-->
<script lang="ts">
  import { blockStyle } from '#lib/utils/block-style.js';
  let {
    index = '',
    name = '',
    origin = '',
    bio = '',
    styles = {}
  }: {
    index?: string;
    name?: string;
    origin?: string;
    bio?: string;
    styles?: Record<string, string>;
  } = $props();

  let inlineStyles = $derived(
    blockStyle(styles)
  );

  let paragraphs = $derived(
    String(bio ?? '')
      .split('\n')
      .map((p) => p.trim())
      .filter(Boolean)
  );
</script>

<section class="cat-artist" style={inlineStyles}>
  <header class="cat-artist-head">
    {#if index}
      <span class="cat-num">{index}</span>
    {/if}
    {#if name}
      <h2 class="cat-name">{name}</h2>
    {/if}
    {#if origin}
      <p class="cat-origin">{origin}</p>
    {/if}
  </header>

  {#if paragraphs.length}
    <div class="cat-bio">
      {#each paragraphs as p}
        <p>{p}</p>
      {/each}
    </div>
  {/if}
</section>

<style>
  .cat-artist {
    color: var(--site-text, #1a1a1a);
    font-family: var(--site-font-body, inherit);
  }

  .cat-artist-head {
    margin-bottom: 2rem;
  }

  .cat-num {
    display: block;
    margin-bottom: 0.75rem;
    font-size: 0.8rem;
    font-weight: 600;
    letter-spacing: 0.3em;
    text-transform: uppercase;
    color: var(--site-accent, #b45309);
  }

  .cat-name {
    margin: 0;
    font-family: var(--site-font-heading, inherit);
    font-size: clamp(2.25rem, 6vw, 4rem);
    font-weight: 400;
    line-height: 1;
    letter-spacing: -0.02em;
    text-transform: uppercase;
  }

  .cat-origin {
    margin: 0.75rem 0 0;
    font-size: 0.95rem;
    letter-spacing: 0.08em;
    color: color-mix(in srgb, var(--site-text, #1a1a1a) 55%, transparent);
  }

  .cat-bio {
    display: grid;
    gap: 1.1rem;
    max-width: 46rem;
  }
  .cat-bio p {
    margin: 0;
    font-size: 1.0625rem;
    line-height: 1.8;
    color: color-mix(in srgb, var(--site-text, #1a1a1a) 78%, transparent);
  }
</style>
