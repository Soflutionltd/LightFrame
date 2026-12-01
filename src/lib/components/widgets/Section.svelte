<!--
  LIGHTFRAME - Section Widget
  Full-width section container
-->
<script lang="ts">
  import { blockStyle } from '#lib/utils/block-style.js';
  import type { Snippet } from 'svelte';

  let {
    styles = {},
    children
  }: {
    styles?: Record<string, string>;
    children?: Snippet;
  } = $props();

  let inlineStyles = $derived(
    blockStyle(styles)
  );
</script>

<section class="section" style={inlineStyles}>
  {#if children}
    {@render children()}
  {:else}
    <div class="section-placeholder">
      Section - Drop widgets here
    </div>
  {/if}
</section>

<style>
  .section {
    width: 100%;
  }

  .section-placeholder {
    padding: 40px;
    text-align: center;
    color: #9ca3af;
    font-size: 14px;
    border: 2px dashed #e5e7eb;
    border-radius: 8px;
    background: #f9fafb;
  }
</style>
