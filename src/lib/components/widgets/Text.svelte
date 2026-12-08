<!--
  LIGHTFRAME - Text Widget
  Paragraphe. `content` est le texte brut (recherche, IA, ancien contenu) ; `contentDoc`, quand il
  existe, porte la mise en forme saisie dans la page (gras, liens, listes). Il est rendu par le
  nettoyage de src/lib/utils/rich-text : rien d'autre que les balises prévues n'en sort.
-->
<script lang="ts">
  import { blockStyle } from '#lib/utils/block-style.js';
  import { textBlockHtml } from '#lib/utils/rich-text.js';
  let {
    content = 'Enter your text here...',
    contentDoc = null,
    styles = {}
  }: {
    content?: string;
    contentDoc?: unknown;
    styles?: Record<string, string>;
  } = $props();

  let inlineStyles = $derived(
    blockStyle(styles)
  );
  let richHtml = $derived(textBlockHtml(contentDoc));
</script>

{#if richHtml}
  <div class="text text-rich" style={inlineStyles} data-lf-text="content" data-lf-rich>{@html richHtml}</div>
{:else}
  <p class="text" style={inlineStyles} data-lf-text="content" data-lf-rich>{content}</p>
{/if}

<style>
  .text {
    margin: 0 0 1em 0;
    line-height: 1.7;
    color: inherit;
  }

  .text-rich :global(:where(p, ul, ol)) {
    margin: 0 0 0.75em;
  }

  .text-rich :global(:where(p, ul, ol):last-child) {
    margin-bottom: 0;
  }

  .text-rich :global(:where(ul, ol)) {
    padding-left: 1.4em;
  }

  .text-rich :global(a) {
    color: inherit;
    text-decoration: underline;
    text-underline-offset: 0.15em;
  }
</style>
