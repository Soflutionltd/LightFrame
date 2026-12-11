<!--
  LIGHTFRAME - Accordion (FAQ) Widget
  100% static-safe using native <details> / <summary> elements (zero client JS).
-->
<script lang="ts">
  import { blockStyle } from '#lib/utils/block-style.js';

  interface AccordionItem {
    question?: string;
    answer?: string;
  }

  let {
    title = '',
    items = [] as AccordionItem[],
    variant = 'bordered',
    openFirst = true,
    styles = {}
  }: {
    title?: string;
    items?: AccordionItem[];
    variant?: 'bordered' | 'minimal';
    openFirst?: boolean;
    styles?: Record<string, string>;
  } = $props();

  let inlineStyles = $derived(blockStyle(styles));
  let safeItems = $derived(
    Array.isArray(items)
      ? items.filter((item) => item && (item.question?.trim() || item.answer?.trim()))
      : []
  );
</script>

<div class="lf-acc" class:is-minimal={variant === 'minimal'} style={inlineStyles}>
  {#if title}
    <h2 class="lf-acc-title">{title}</h2>
  {/if}
  <div class="lf-acc-list">
    {#each safeItems as item, idx (idx)}
      <details class="lf-acc-item" open={openFirst && idx === 0}>
        <summary class="lf-acc-q">
          <span>{item.question || 'Question'}</span>
          <span class="lf-acc-plus" aria-hidden="true"></span>
        </summary>
        <div class="lf-acc-a">
          <p>{item.answer || ''}</p>
        </div>
      </details>
    {/each}
  </div>
</div>

<style>
  .lf-acc {
    width: 100%;
    max-width: 820px;
    margin: 0 auto;
    color: var(--site-text, #111111);
  }

  .lf-acc-title {
    margin: 0 0 1.5rem;
    font-family: var(--site-font-heading, inherit);
    font-size: clamp(1.5rem, 3vw, 2.25rem);
    line-height: 1.2;
  }

  .lf-acc-list {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .lf-acc.is-minimal .lf-acc-list {
    gap: 0;
    border-top: 1px solid var(--site-border, #e5e7eb);
  }

  .lf-acc-item {
    border: 1px solid var(--site-border, #e5e7eb);
    border-radius: var(--site-radius, 10px);
    background: var(--site-bg, #ffffff);
    overflow: hidden;
  }

  .lf-acc.is-minimal .lf-acc-item {
    border: 0;
    border-bottom: 1px solid var(--site-border, #e5e7eb);
    border-radius: 0;
    background: transparent;
  }

  .lf-acc-q {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 1.1rem 1.25rem;
    font-weight: 600;
    font-size: 1.02rem;
    cursor: pointer;
    list-style: none;
  }

  .lf-acc.is-minimal .lf-acc-q {
    padding: 1.15rem 0;
  }

  .lf-acc-q::-webkit-details-marker {
    display: none;
  }

  .lf-acc-plus {
    position: relative;
    width: 16px;
    height: 16px;
    flex-shrink: 0;
  }

  .lf-acc-plus::before,
  .lf-acc-plus::after {
    content: '';
    position: absolute;
    background: currentColor;
    border-radius: 1px;
    transition: transform 180ms ease;
  }

  .lf-acc-plus::before {
    top: 7px;
    left: 1px;
    right: 1px;
    height: 2px;
  }

  .lf-acc-plus::after {
    left: 7px;
    top: 1px;
    bottom: 1px;
    width: 2px;
  }

  .lf-acc-item[open] .lf-acc-plus::after {
    transform: rotate(90deg);
    opacity: 0;
  }

  .lf-acc-a {
    padding: 0 1.25rem 1.15rem;
    color: var(--site-muted, #52525b);
    line-height: 1.65;
  }

  .lf-acc.is-minimal .lf-acc-a {
    padding: 0 0 1.2rem;
  }

  .lf-acc-a p {
    margin: 0;
    white-space: pre-line;
  }
</style>
