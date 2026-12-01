<!--
  LIGHTFRAME - Text Widget
  Paragraph text block
-->
<script lang="ts">
  import { blockStyle } from '#lib/utils/block-style.js';
  let {
    content = 'Enter your text here...',
    styles = {}
  }: {
    content?: string;
    styles?: Record<string, string>;
  } = $props();

  let inlineStyles = $derived(
    blockStyle(styles)
  );
</script>

<p class="text" style={inlineStyles}>
  {content}
</p>

<style>
  .text {
    margin: 0 0 1em 0;
    line-height: 1.7;
    color: inherit;
  }
</style>
