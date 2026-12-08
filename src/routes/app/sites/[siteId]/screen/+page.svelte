<!--
  LIGHTFRAME — Coque intégrée pour un écran relié / extension satellite.
  Affiche le Worker satellite plein cadre à droite de la barre latérale LightFrame,
  avec la barre IA flottante en bas et synchronisation live après modification IA.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import { ExternalLink, RefreshCw } from '#lib/components/icons.js';
  import { m } from '#lib/paraglide/messages.js';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  let iframeEl = $state<HTMLIFrameElement | null>(null);
  let frameLoading = $state(true);

  function reloadFrame() {
    if (!iframeEl) return;
    frameLoading = true;
    try {
      iframeEl.contentWindow?.location.reload();
    } catch {
      iframeEl.src = data.embedSrc;
    }
  }

  onMount(() => {
    let ackReceived = false;

    function onWindowMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      const payload = event.data as { type?: unknown } | null;
      if (payload?.type === 'lightframe:refresh-ack') {
        ackReceived = true;
      }
    }

    function onExtensionMutated(event: Event) {
      const detail = (event as CustomEvent<{ screenPath?: string; refreshHint?: string | null }>).detail;
      if (detail?.screenPath && detail.screenPath !== data.screen.path) return;
      if (!iframeEl?.contentWindow) return;

      ackReceived = false;
      iframeEl.contentWindow.postMessage(
        {
          type: 'lightframe:refresh',
          source: 'lightframe-ai',
          refreshHint: detail?.refreshHint ?? 'reload'
        },
        window.location.origin
      );

      // Si le Worker satellite ne gère pas encore le message `lightframe:refresh`, on recharge doucement le cadre.
      setTimeout(() => {
        if (!ackReceived) reloadFrame();
      }, 280);
    }

    window.addEventListener('message', onWindowMessage);
    window.addEventListener('lf:extension-mutated', onExtensionMutated);
    return () => {
      window.removeEventListener('message', onWindowMessage);
      window.removeEventListener('lf:extension-mutated', onExtensionMutated);
    };
  });
</script>

<svelte:head>
  <title>{data.screen.label} | Lightframe</title>
</svelte:head>

<div class="screen-shell">
  <header class="screen-strip">
    <div class="screen-strip-title">
      <span class="screen-name">{data.screen.label}</span>
      <code class="screen-path">{data.screen.path}</code>
    </div>
    <div class="screen-strip-actions">
      <button type="button" class="strip-btn" onclick={reloadFrame} title={m.extai_reload_screen()}>
        <RefreshCw size={13} class={frameLoading ? 'spin' : ''} />
        <span>{m.extai_reload_screen()}</span>
      </button>
      <a
        class="strip-btn"
        href={data.directHref}
        target="_blank"
        rel="noopener noreferrer"
        title={m.extai_open_standalone()}
        data-sveltekit-reload
        data-sveltekit-preload-data="off"
      >
        <ExternalLink size={13} />
        <span>{m.extai_open_standalone()}</span>
      </a>
    </div>
  </header>

  <div class="frame-wrap">
    <iframe
      bind:this={iframeEl}
      class="screen-frame"
      src={data.embedSrc}
      title={data.screen.label}
      onload={() => (frameLoading = false)}
    ></iframe>
  </div>
</div>

<style>
  .screen-shell {
    display: flex;
    flex-direction: column;
    height: 100vh;
    width: 100%;
    min-height: 0;
  }

  .screen-strip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 8px 16px;
    border-bottom: 1px solid var(--color-border);
    background: var(--color-bg-primary);
    flex-shrink: 0;
  }

  .screen-strip-title {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  .screen-name {
    font-size: 13px;
    font-weight: 600;
    color: var(--color-text-primary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .screen-path {
    font-size: 11px;
    color: var(--color-text-muted);
    background: var(--color-bg-secondary);
    padding: 2px 7px;
    border-radius: 6px;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  }

  .screen-strip-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .strip-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 5px 10px;
    border: 1px solid var(--color-border);
    border-radius: 8px;
    background: var(--color-bg-primary);
    color: var(--color-text-secondary);
    font-size: 12px;
    font-weight: 500;
    text-decoration: none;
    cursor: pointer;
    transition: background-color 0.12s, color 0.12s;
  }

  .strip-btn:hover {
    background: var(--color-bg-secondary);
    color: var(--color-text-primary);
  }

  .frame-wrap {
    flex: 1;
    min-height: 0;
    position: relative;
    background: var(--color-bg-primary);
  }

  .screen-frame {
    width: 100%;
    height: 100%;
    border: none;
    display: block;
    background: var(--color-bg-primary);
  }

  :global(.screen-shell .spin) {
    animation: lf-spin 0.8s linear infinite;
  }

  @keyframes lf-spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
