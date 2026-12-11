<!--
  LIGHTFRAME — NavMenu widget (STATIC_SAFE)
  Menu de navigation éditable pour les Template Parts (en-tête ou pied de page).
  Gère les séparateurs (/ · |), la casse, le soulignement du lien actif et le menu burger mobile
  via `site-runtime` (zéro hydratation Svelte côté visiteur).
-->
<script lang="ts">
  import { page } from '$app/state';
  import { blockStyle } from '#lib/utils/block-style.js';
  import { renderableHref } from '#lib/utils/safe-href.js';
  import { localHref, publicText, siteLocale } from '#lib/content-i18n/public-text.js';
  import type { MenuItem } from '#lib/types/content.js';

  const locale = siteLocale();

  const SEPARATORS: Record<string, string> = {
    none: '',
    slash: '/',
    dot: '·',
    pipe: '|'
  };

  let {
    menuSlug = 'primary',
    items = [] as MenuItem[],
    separator = 'none',
    uppercase = false,
    underlineActive = false,
    align = 'right',
    gap = '1.25rem',
    mobileMenu = true,
    styles = {}
  }: {
    menuSlug?: 'primary' | 'footer' | 'legal';
    items?: MenuItem[];
    separator?: 'none' | 'slash' | 'dot' | 'pipe';
    uppercase?: boolean;
    underlineActive?: boolean;
    align?: 'left' | 'center' | 'right';
    gap?: string;
    mobileMenu?: boolean;
    styles?: Record<string, string>;
  } = $props();

  let pathname = $derived(page.url.pathname);
  let sepChar = $derived(SEPARATORS[separator] ?? '');
  let inlineStyles = $derived(blockStyle(styles));

  function isActive(url: string): boolean {
    if (!url || !url.startsWith('/')) return false;
    const clean = (value: string) => value.replace(/\/+$/, '') || '/';
    const cur = clean(pathname);
    const target = clean(url);
    if (target === '/' || target === clean(localHref(locale(), '/'))) return cur === target;
    return cur === target || cur.startsWith(`${target}/`);
  }
</script>

<div class="lf-navmenu-wrap align-{align}" style={inlineStyles} data-lf-menu-slug={menuSlug}>
  <nav class="lf-navmenu" class:is-upper={uppercase} class:is-underline={underlineActive} aria-label={publicText(locale().lang, 'mainNav')}>
    <ul style:--lf-nav-gap={gap}>
      {#each items as item, idx (item.id)}
        {#if idx > 0 && sepChar}
          <li class="lf-navmenu-sep" aria-hidden="true">{sepChar}</li>
        {/if}
        <li class:has-sub={Boolean(item.children?.length)}>
          {#if item.url || !item.children?.length}
            <a
              href={renderableHref(item.url)}
              class="lf-navmenu-link"
              class:is-active={isActive(item.url)}
              aria-current={isActive(item.url) ? 'page' : undefined}
            >
              {item.label}
            </a>
          {:else}
            <button type="button" class="lf-navmenu-link" aria-haspopup="true">{item.label}</button>
          {/if}
          {#if item.children?.length}
            <ul class="lf-navmenu-sub">
              {#each item.children as child (child.id)}
                <li>
                  <a href={renderableHref(child.url)} aria-current={isActive(child.url) ? 'page' : undefined}>
                    {child.label}
                  </a>
                </li>
              {/each}
            </ul>
          {/if}
        </li>
      {/each}
    </ul>
  </nav>

  {#if mobileMenu && items.length}
    <button
      type="button"
      class="lf-navmenu-burger"
      aria-expanded="false"
      aria-controls="lf-mobile-nav"
      aria-label={publicText(locale().lang, 'menuOpen')}
      data-lf-burger
      data-lf-open={publicText(locale().lang, 'menuOpen')}
      data-lf-close={publicText(locale().lang, 'menuClose')}
    >
      <span></span>
      <span></span>
    </button>

    <div id="lf-mobile-nav" class="lf-navmenu-overlay" data-lf-mobile-nav hidden>
      <nav aria-label={publicText(locale().lang, 'mobileNav')}>
        <ul>
          {#each items as item (item.id)}
            <li>
              <a href={renderableHref(item.url)} class:is-active={isActive(item.url)} aria-current={isActive(item.url) ? 'page' : undefined}>
                {item.label}
              </a>
              {#if item.children?.length}
                <ul class="lf-navmenu-mobile-sub">
                  {#each item.children as child (child.id)}
                    <li><a href={renderableHref(child.url)}>{child.label}</a></li>
                  {/each}
                </ul>
              {/if}
            </li>
          {/each}
        </ul>
      </nav>
    </div>
  {/if}
</div>

<style>
  .lf-navmenu-wrap {
    display: flex;
    align-items: center;
    width: 100%;
  }

  .lf-navmenu-wrap.align-left {
    justify-content: flex-start;
  }

  .lf-navmenu-wrap.align-center {
    justify-content: center;
  }

  .lf-navmenu-wrap.align-right {
    justify-content: flex-end;
  }

  .lf-navmenu ul {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--lf-nav-gap, 1.25rem);
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .lf-navmenu li {
    position: relative;
  }

  .lf-navmenu-sep {
    opacity: 0.4;
    user-select: none;
    font-size: 0.8em;
  }

  .lf-navmenu-link {
    display: inline-block;
    padding: 0.25rem 0;
    border: 0;
    background: none;
    color: var(--site-text, #111111);
    font: inherit;
    font-size: 0.8125rem;
    letter-spacing: 0.08em;
    text-decoration: none;
    cursor: pointer;
    transition: opacity 0.2s ease;
  }

  .lf-navmenu.is-upper .lf-navmenu-link {
    text-transform: uppercase;
  }

  .lf-navmenu-link:hover {
    opacity: 0.65;
  }

  .lf-navmenu.is-underline .lf-navmenu-link.is-active {
    text-decoration: underline;
    text-underline-offset: 0.35em;
    text-decoration-thickness: 1px;
  }

  .lf-navmenu-sub {
    display: none;
    position: absolute;
    top: 100%;
    left: 0;
    min-width: 11rem;
    padding: 0.5rem 0;
    background: var(--site-bg, #ffffff);
    border: 1px solid var(--site-border, #e5e7eb);
    z-index: 50;
    flex-direction: column;
    align-items: stretch;
    gap: 0;
  }

  .lf-navmenu li.has-sub:hover > .lf-navmenu-sub,
  .lf-navmenu li.has-sub:focus-within > .lf-navmenu-sub {
    display: flex;
  }

  .lf-navmenu-sub a {
    display: block;
    padding: 0.45rem 0.9rem;
    color: var(--site-text, #111111);
    text-decoration: none;
    font-size: 0.8125rem;
  }

  .lf-navmenu-sub a:hover {
    opacity: 0.65;
  }

  .lf-navmenu-burger {
    display: none;
    flex-direction: column;
    justify-content: center;
    gap: 6px;
    width: 40px;
    height: 40px;
    padding: 8px;
    border: 0;
    background: transparent;
    color: var(--site-text, #111111);
    cursor: pointer;
  }

  .lf-navmenu-burger span {
    display: block;
    width: 100%;
    height: 1.5px;
    background: currentColor;
    transition: transform 0.25s ease;
  }

  .lf-navmenu-burger:global(.is-open) span:first-child {
    transform: translateY(3.75px) rotate(45deg);
  }

  .lf-navmenu-burger:global(.is-open) span:last-child {
    transform: translateY(-3.75px) rotate(-45deg);
  }

  .lf-navmenu-overlay {
    position: fixed;
    inset: 0;
    z-index: 90;
    background: var(--site-bg, #ffffff);
    color: var(--site-text, #111111);
    padding: 5.5rem 2rem 2rem;
    overflow-y: auto;
  }

  .lf-navmenu-overlay[hidden] {
    display: none;
  }

  .lf-navmenu-overlay ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
  }

  .lf-navmenu-overlay a {
    color: inherit;
    text-decoration: none;
    font-size: 1.35rem;
    letter-spacing: 0.06em;
  }

  .lf-navmenu-overlay a.is-active {
    text-decoration: underline;
    text-underline-offset: 0.3em;
  }

  .lf-navmenu-mobile-sub {
    margin-top: 0.65rem;
    padding-left: 1rem;
    gap: 0.6rem;
  }

  .lf-navmenu-mobile-sub a {
    font-size: 1rem;
    opacity: 0.78;
  }

  @media (max-width: 899px) {
    .lf-navmenu {
      display: none;
    }

    .lf-navmenu-burger {
      display: inline-flex;
      position: relative;
      z-index: 95;
    }
  }
</style>
