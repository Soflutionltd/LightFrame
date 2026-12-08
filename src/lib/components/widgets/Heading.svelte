<!--
  LIGHTFRAME - Heading Widget
  Heading text (H1-H6)
-->
<script lang="ts">
  import { blockStyle } from '#lib/utils/block-style.js';
  let {
    text = 'Heading',
    level = 'h2',
    styles = {}
  }: {
    text?: string;
    level?: 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
    styles?: Record<string, string>;
  } = $props();

  let inlineStyles = $derived(
    blockStyle(styles)
  );
</script>

{#if level === 'h1'}
  <h1 class="heading h1" style={inlineStyles} data-lf-text="text">{text}</h1>
{:else if level === 'h2'}
  <h2 class="heading h2" style={inlineStyles} data-lf-text="text">{text}</h2>
{:else if level === 'h3'}
  <h3 class="heading h3" style={inlineStyles} data-lf-text="text">{text}</h3>
{:else if level === 'h4'}
  <h4 class="heading h4" style={inlineStyles} data-lf-text="text">{text}</h4>
{:else if level === 'h5'}
  <h5 class="heading h5" style={inlineStyles} data-lf-text="text">{text}</h5>
{:else}
  <h6 class="heading h6" style={inlineStyles} data-lf-text="text">{text}</h6>
{/if}

<style>
  .heading {
    margin: 0 0 0.5em 0;
    line-height: 1.2;
    color: inherit;
  }

  .h1 {
    font-size: 3rem;
    font-weight: 800;
    letter-spacing: -0.02em;
  }

  .h2 {
    font-size: 2.25rem;
    font-weight: 700;
    letter-spacing: -0.01em;
  }

  .h3 {
    font-size: 1.875rem;
    font-weight: 600;
  }

  .h4 {
    font-size: 1.5rem;
    font-weight: 600;
  }

  .h5 {
    font-size: 1.25rem;
    font-weight: 500;
  }

  .h6 {
    font-size: 1rem;
    font-weight: 500;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }
</style>
