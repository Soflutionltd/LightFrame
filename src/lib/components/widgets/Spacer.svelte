<!--
  LIGHTFRAME - Spacer Widget
  Vertical spacing element
-->
<script lang="ts">
  import { blockStyle } from '#lib/utils/block-style.js';
  let {
    height = '40px',
    styles = {}
  }: {
    height?: string;
    styles?: Record<string, string>;
  } = $props();

  let inlineStyles = $derived(
    `height: ${height}; ` +
    blockStyle(styles)
  );
</script>

<div class="spacer" style={inlineStyles} aria-hidden="true"></div>

<style>
  .spacer {
    width: 100%;
  }
</style>
