<!--
  LIGHTFRAME - Divider Widget
  Horizontal line separator
-->
<script lang="ts">
  import { blockStyle } from '#lib/utils/block-style.js';
  let {
    styles = {}
  }: {
    styles?: Record<string, string>;
  } = $props();

  let inlineStyles = $derived(
    blockStyle(styles)
  );
</script>

<hr class="divider" style={inlineStyles} />

<style>
  .divider {
    width: 100%;
    border: none;
    border-top: 1px solid #e5e7eb;
    margin: 40px 0;
  }
</style>
