<!--
  LIGHTFRAME - Button Widget
  Clickable button with variants
-->
<script lang="ts">
  import { renderableHref } from '#lib/utils/safe-href.js';
  import { blockStyle } from '#lib/utils/block-style.js';
  let {
    text = 'Click Me',
    link = '#',
    variant = 'primary',
    size = 'md',
    styles = {},
    onclick
  }: {
    text?: string;
    link?: string;
    variant?: 'primary' | 'secondary' | 'outline' | 'ghost';
    size?: 'sm' | 'md' | 'lg';
    styles?: Record<string, string>;
    onclick?: () => void;
  } = $props();

  let inlineStyles = $derived(
    blockStyle(styles)
  );
</script>

{#if onclick}
  <button
    class="btn btn-{variant} btn-{size}"
    style={inlineStyles}
    onclick={onclick}
  >
    {text}
  </button>
{:else}
  <a
    href={renderableHref(link)}
    class="btn btn-{variant} btn-{size}"
    style={inlineStyles}
    data-lf-text="text"
  >
    {text}
  </a>
{/if}

<style>
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    font-weight: 600;
    text-decoration: none;
    border: none;
    border-radius: var(--site-radius, 8px);
    cursor: pointer;
    transition: all 0.2s ease;
    white-space: nowrap;
  }

  /* Sizes */
  .btn-sm {
    padding: 8px 16px;
    font-size: 14px;
  }

  .btn-md {
    padding: 12px 24px;
    font-size: 16px;
  }

  .btn-lg {
    padding: 16px 32px;
    font-size: 18px;
  }

  /* Variants */
  /* Couleur du site (réglages Apparence) ; l'indigo ne sert que si le site n'en définit pas. */
  .btn-primary {
    background: var(--site-primary, #4f46e5);
    color: var(--site-on-primary, white);
    box-shadow: 0 4px 14px color-mix(in srgb, var(--site-primary, #4f46e5) 30%, transparent);
  }

  .btn-primary:hover {
    transform: translateY(-2px);
    box-shadow: 0 8px 20px color-mix(in srgb, var(--site-primary, #4f46e5) 40%, transparent);
  }

  .btn-secondary {
    background: var(--site-text, #1f2937);
    color: var(--site-bg, white);
  }

  .btn-secondary:hover {
    opacity: 0.86;
    transform: translateY(-1px);
  }

  .btn-outline {
    background: transparent;
    color: var(--site-primary, #4f46e5);
    border: 2px solid var(--site-primary, #4f46e5);
  }

  .btn-outline:hover {
    background: var(--site-primary, #4f46e5);
    color: var(--site-on-primary, white);
  }

  .btn-ghost {
    background: transparent;
    color: var(--site-primary, #4f46e5);
  }

  .btn-ghost:hover {
    background: color-mix(in srgb, var(--site-primary, #4f46e5) 10%, transparent);
  }
</style>
