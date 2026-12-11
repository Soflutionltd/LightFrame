<!--
  LIGHTFRAME — SiteLogo widget (STATIC_SAFE)
  Affiche le logo du site (ou son nom) avec lien vers l'accueil. Pensé pour les Template Parts.
-->
<script lang="ts">
  import { blockStyle } from '#lib/utils/block-style.js';
  import { renderableHref } from '#lib/utils/safe-href.js';
  import { safeImageSrc } from '#lib/utils/rich-text.js';
  import { localHref, siteLocale } from '#lib/content-i18n/public-text.js';

  const locale = siteLocale();

  let {
    src = '',
    text = '',
    href = '/',
    maxHeight = '44px',
    align = 'left',
    siteLogo = '',
    siteName = '',
    styles = {}
  }: {
    src?: string;
    text?: string;
    href?: string;
    maxHeight?: string;
    align?: 'left' | 'center' | 'right';
    siteLogo?: string;
    siteName?: string;
    styles?: Record<string, string>;
  } = $props();

  let resolvedSrc = $derived(safeImageSrc(src) ?? safeImageSrc(siteLogo) ?? '');
  let resolvedText = $derived(text || siteName || 'LightFrame');
  let resolvedHref = $derived(href === '/' ? localHref(locale(), '/') : renderableHref(href));
  let inlineStyles = $derived(blockStyle(styles));
</script>

<div class="lf-site-logo-wrap align-{align}" style={inlineStyles}>
  <a href={resolvedHref} class="lf-site-logo" class:has-img={Boolean(resolvedSrc)}>
    {#if resolvedSrc}
      <img src={resolvedSrc} alt={resolvedText} style:max-height={maxHeight} draggable="false" />
    {:else}
      <span>{resolvedText}</span>
    {/if}
  </a>
</div>

<style>
  .lf-site-logo-wrap {
    display: flex;
    align-items: center;
  }

  .lf-site-logo-wrap.align-left {
    justify-content: flex-start;
  }

  .lf-site-logo-wrap.align-center {
    justify-content: center;
  }

  .lf-site-logo-wrap.align-right {
    justify-content: flex-end;
  }

  .lf-site-logo {
    display: inline-flex;
    align-items: center;
    text-decoration: none;
    color: var(--site-text, #111111);
    font-family: var(--site-font-heading, inherit);
    font-size: 1.125rem;
    font-weight: 600;
    letter-spacing: 0.04em;
    line-height: 1;
  }

  .lf-site-logo img {
    display: block;
    width: auto;
    height: auto;
    object-fit: contain;
  }
</style>
