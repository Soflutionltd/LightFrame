<!--
  LIGHTFRAME - Embed Widget
  Sandboxed, allowlisted HTTPS iframe for maps (Google Maps, OpenStreetMap), Calendly, Cal.com, etc.
  100% static-safe (zero client JS).
-->
<script lang="ts">
  import { blockStyle } from '#lib/utils/block-style.js';
  import { sanitizeEmbedUrl } from '#lib/utils/embed-url.js';

  let {
    url = '',
    title = 'Contenu intégré',
    height = '420px',
    borderRadius = '12px',
    styles = {}
  }: {
    url?: string;
    title?: string;
    height?: string;
    borderRadius?: string;
    styles?: Record<string, string>;
  } = $props();

  let inlineStyles = $derived(blockStyle(styles));
  let safeUrl = $derived(sanitizeEmbedUrl(url));
</script>

<div class="lf-embed" style={inlineStyles}>
  {#if safeUrl}
    <iframe
      src={safeUrl}
      title={title || 'Embedded content'}
      loading="lazy"
      referrerpolicy="no-referrer"
      sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
      style:height={height || '420px'}
      style:border-radius={borderRadius || '12px'}
      class="lf-embed-frame"
    ></iframe>
  {:else}
    <div class="lf-embed-placeholder" style:height={height || '240px'} style:border-radius={borderRadius || '12px'}>
      <p>Google Maps, OpenStreetMap, Calendly, Cal.com, Tally, Typeform, Figma…</p>
    </div>
  {/if}
</div>

<style>
  .lf-embed {
    width: 100%;
  }

  .lf-embed-frame {
    display: block;
    width: 100%;
    border: 1px solid var(--site-border, #e5e7eb);
    background: var(--site-bg, #ffffff);
  }

  .lf-embed-placeholder {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1.5rem;
    border: 1px dashed var(--site-border, #cbd5e1);
    color: var(--site-muted, #64748b);
    font-size: 0.9rem;
    text-align: center;
  }

  .lf-embed-placeholder p {
    margin: 0;
  }
</style>
