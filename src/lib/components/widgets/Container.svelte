<!--
  LIGHTFRAME - Container Widget
  Centered content container with max-width
-->
<script lang="ts">
  import { blockStyle } from '#lib/utils/block-style.js';
  import type { Snippet } from 'svelte';

  let {
    maxWidth = '1200px',
    styles = {},
    children
  }: {
    maxWidth?: string;
    styles?: Record<string, string>;
    children?: Snippet;
  } = $props();

  let inlineStyles = $derived(
    `max-width: ${maxWidth}; ` +
    blockStyle(styles)
  );
</script>

<div class="container" style={inlineStyles}>
  {#if children}
    {@render children()}
  {:else}
    <div class="container-placeholder">
      Container - Drop widgets here
    </div>
  {/if}
</div>

<style>
  .container {
    width: 100%;
    margin-left: auto;
    margin-right: auto;
    padding-left: 20px;
    padding-right: 20px;
  }

  .container-placeholder {
    padding: 40px;
    text-align: center;
    color: #9ca3af;
    font-size: 14px;
    border: 2px dashed #e5e7eb;
    border-radius: 8px;
    background: #f9fafb;
  }
</style>
