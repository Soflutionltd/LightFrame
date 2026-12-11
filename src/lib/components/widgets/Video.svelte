<!--
  LIGHTFRAME — Video widget (STATIC_SAFE)
  Lecteur YouTube / Vimeo à façade légère (0 iframe et 0 script tiers avant le clic) ou MP4 direct.
-->
<script lang="ts">
  import { blockStyle } from '#lib/utils/block-style.js';
  import { parseVideoUrl } from '#lib/utils/video-embed.js';
  import { safeImageSrc } from '#lib/utils/rich-text.js';

  let {
    url = '',
    title = 'Video',
    poster = '',
    aspectRatio = '16 / 9',
    borderRadius = '0px',
    styles = {}
  }: {
    url?: string;
    title?: string;
    poster?: string;
    aspectRatio?: string;
    borderRadius?: string;
    styles?: Record<string, string>;
  } = $props();

  let inlineStyles = $derived(blockStyle(styles));
  let parsed = $derived(parseVideoUrl(url));
  let resolvedPoster = $derived(
    safeImageSrc(poster) ?? (parsed && parsed.kind !== 'direct' ? parsed.posterUrl : '')
  );
</script>

<div
  class="lf-video"
  style="{inlineStyles}; --lf-video-ratio: {aspectRatio}; --lf-video-radius: {borderRadius};"
>
  {#if !parsed}
    <div class="lf-video-empty">{title || 'Video'}</div>
  {:else if parsed.kind === 'direct'}
    <video class="lf-video-el" src={parsed.src} poster={resolvedPoster || undefined} controls preload="metadata">
      <track kind="captions" />
    </video>
  {:else}
    <button
      type="button"
      class="lf-video-facade"
      data-lf-video-play
      data-lf-video-src={parsed.embedUrl}
      data-lf-video-title={title}
      aria-label={title}
    >
      {#if resolvedPoster}
        <img src={resolvedPoster} alt={title} class="lf-video-poster" loading="lazy" />
      {/if}
      <span class="lf-video-play" aria-hidden="true">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor">
          <polygon points="6 4 20 12 6 20 6 4" />
        </svg>
      </span>
    </button>
  {/if}
</div>

<style>
  .lf-video {
    position: relative;
    width: 100%;
    aspect-ratio: var(--lf-video-ratio, 16 / 9);
    border-radius: var(--lf-video-radius, 0px);
    overflow: hidden;
    background: #111111;
  }

  .lf-video-el,
  .lf-video :global(iframe) {
    display: block;
    width: 100%;
    height: 100%;
    border: 0;
  }

  .lf-video-facade {
    position: relative;
    display: block;
    width: 100%;
    height: 100%;
    padding: 0;
    border: 0;
    background: #111111;
    cursor: pointer;
  }

  .lf-video-poster {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    transition: transform 0.4s ease, opacity 0.3s ease;
  }

  .lf-video-facade:hover .lf-video-poster {
    transform: scale(1.02);
    opacity: 0.9;
  }

  .lf-video-play {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: 68px;
    height: 68px;
    border-radius: 999px;
    background: rgba(0, 0, 0, 0.72);
    color: #ffffff;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition: background 0.2s ease, transform 0.2s ease;
  }

  .lf-video-facade:hover .lf-video-play {
    background: rgba(0, 0, 0, 0.9);
    transform: translate(-50%, -50%) scale(1.06);
  }

  .lf-video-empty {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #9ca3af;
    font-size: 0.875rem;
  }
</style>
