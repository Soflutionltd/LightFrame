<!--
  LIGHTFRAME — SideRail widget (STATIC_SAFE)
  Mentions ou lien vertical fixe sur le bord gauche ou droit de l'écran (ex. compte social).
-->
<script lang="ts">
  import { blockStyle } from '#lib/utils/block-style.js';
  import { renderableHref } from '#lib/utils/safe-href.js';

  let {
    text = '',
    href = '',
    side = 'left',
    offset = '24px',
    styles = {}
  }: {
    text?: string;
    href?: string;
    side?: 'left' | 'right';
    offset?: string;
    styles?: Record<string, string>;
  } = $props();

  let inlineStyles = $derived(blockStyle(styles));
  let isExternal = $derived(/^https?:\/\//.test(href));
</script>

{#if text}
  <aside
    class="lf-side-rail side-{side}"
    style="{inlineStyles}; --lf-rail-offset: {offset};"
  >
    {#if href}
      <a
        href={renderableHref(href)}
        target={isExternal ? '_blank' : undefined}
        rel={isExternal ? 'noopener noreferrer' : undefined}
      >
        {text}
      </a>
    {:else}
      <span>{text}</span>
    {/if}
  </aside>
{/if}

<style>
  .lf-side-rail {
    position: fixed;
    top: 50%;
    z-index: 40;
    transform: translateY(-50%);
    writing-mode: vertical-rl;
    font-size: 0.6875rem;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--site-text, #111111);
    line-height: 1;
  }

  .lf-side-rail.side-left {
    left: var(--lf-rail-offset, 24px);
    transform: translateY(-50%) rotate(180deg);
  }

  .lf-side-rail.side-right {
    right: var(--lf-rail-offset, 24px);
  }

  .lf-side-rail a {
    color: inherit;
    text-decoration: none;
    transition: opacity 0.2s ease;
  }

  .lf-side-rail a:hover {
    opacity: 0.6;
  }

  @media (max-width: 900px) {
    .lf-side-rail {
      display: none;
    }
  }
</style>
