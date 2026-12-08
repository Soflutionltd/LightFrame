<!--
  LIGHTFRAME — Aperçu réel de la page dans un cadre.

  Le cadre charge la vraie page publique en mode aperçu : mêmes composants,
  mêmes styles et menus (brouillons), et surtout une vraie largeur d'écran,
  donc les règles responsive des widgets s'appliquent comme en ligne.
  L'éditeur lui envoie les blocs à chaque modification, sans enregistrer.
  Le cadre est rendu à la largeur de l'appareil puis réduit pour tenir dans
  l'espace disponible.
-->
<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { DEVICE_WIDTHS, type Block, type Device } from '#lib/types/index.js';
  import {
    EMBED_PARAM,
    isFrameMessage,
    type BlockAction,
    type DropPosition,
    type FromFrameMessage,
    type PeerMark,
    type ToFrameMessage
  } from '#lib/utils/preview-protocol.js';
  import { Loader2 } from '#lib/components/icons.js';

  let {
    path,
    blocks,
    selectedBlockId,
    hoveredBlockId,
    peerMarks = [],
    device,
    isPreviewing,
    onselectBlock,
    onhoverBlock,
    onaction,
    ondrop,
    ontext
  }: {
    /** Chemin public de la page (ex. `/`, `/artistes/jonone`). */
    path: string;
    blocks: Block[];
    selectedBlockId: string | null;
    hoveredBlockId: string | null;
    /** Blocs sélectionnés par les autres personnes présentes. */
    peerMarks?: PeerMark[];
    device: Device;
    isPreviewing: boolean;
    onselectBlock: (id: string | null) => void;
    onhoverBlock: (id: string | null) => void;
    onaction: (action: BlockAction, id: string) => void;
    ondrop: (payload: string, targetId: string | null, position: DropPosition) => void;
    /** Texte modifié sur place dans la page : début, propriétés à écrire à chaque frappe, fin. */
    ontext: (event: { phase: 'start' | 'end'; id: string } | { phase: 'change'; id: string; props: Record<string, unknown> }) => void;
  } = $props();

  let iframe = $state<HTMLIFrameElement>();
  let stageWidth = $state(0);
  let stageHeight = $state(0);
  /** Incrémenté à chaque chargement du pont : l'état complet est renvoyé au nouveau document. */
  let readyCount = $state(0);

  let frameSrc = $derived(
    `${path}${path.includes('?') ? '&' : '?'}lf-preview=1&${EMBED_PARAM}=1`
  );

  const STAGE_PADDING = 32;
  let frameWidth = $derived(
    device === 'desktop'
      ? Math.max(DEVICE_WIDTHS.desktop, stageWidth - STAGE_PADDING)
      : DEVICE_WIDTHS[device]
  );
  let scale = $derived(
    stageWidth > 0 ? Math.min(1, (stageWidth - STAGE_PADDING) / frameWidth) : 1
  );
  let frameHeight = $derived(
    stageHeight > 0 ? (stageHeight - STAGE_PADDING) / scale : 800
  );

  function send(message: ToFrameMessage) {
    iframe?.contentWindow?.postMessage(message, location.origin);
  }

  $effect(() => {
    function onMessage(e: MessageEvent) {
      if (e.origin !== location.origin || !iframe || e.source !== iframe.contentWindow) return;
      if (!isFrameMessage<FromFrameMessage>(e.data)) return;
      const msg = e.data;
      switch (msg.type) {
        case 'lf:ready':
          readyCount += 1;
          break;
        case 'lf:select':
          onselectBlock(msg.id);
          break;
        case 'lf:hover':
          onhoverBlock(msg.id);
          break;
        case 'lf:action':
          onaction(msg.action, msg.id);
          break;
        case 'lf:drop':
          ondrop(msg.payload, msg.targetId, msg.position);
          break;
        case 'lf:text-start':
          ontext({ phase: 'start', id: msg.id });
          break;
        case 'lf:text':
          ontext({ phase: 'change', id: msg.id, props: msg.props });
          break;
        case 'lf:text-end':
          ontext({ phase: 'end', id: msg.id });
          break;
      }
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  });

  $effect(() => {
    if (readyCount === 0) return;
    send({ type: 'lf:blocks', blocks: $state.snapshot(blocks) as Block[] });
  });

  $effect(() => {
    if (readyCount === 0) return;
    send({
      type: 'lf:selection',
      selectedId: selectedBlockId,
      hoveredId: hoveredBlockId,
      mode: isPreviewing ? 'preview' : 'edit',
      peers: $state.snapshot(peerMarks) as PeerMark[]
    });
  });

  // En mode aperçu, le visiteur peut naviguer ; au retour en édition, on revient sur la page éditée.
  $effect(() => {
    if (isPreviewing || !iframe) return;
    const current = iframe.contentWindow?.location;
    if (!current || current.href === 'about:blank') return;
    if (current.pathname + current.search !== frameSrc) {
      iframe.src = frameSrc;
    }
  });
</script>

<div class="frame-stage" bind:clientWidth={stageWidth} bind:clientHeight={stageHeight}>
  <div
    class="frame-shell"
    class:device-frame={device !== 'desktop'}
    style:width="{frameWidth * scale}px"
    style:height="{frameHeight * scale}px"
  >
    <iframe
      bind:this={iframe}
      src={frameSrc}
      title={m.ed_frame_title()}
      style:width="{frameWidth}px"
      style:height="{frameHeight}px"
      style:transform="scale({scale})"
    ></iframe>

    {#if readyCount === 0}
      <div class="frame-loading" role="status">
        <Loader2 size={20} class="spin" />
        <span>{m.ed_frame_loading()}</span>
      </div>
    {/if}
  </div>
</div>

<style>
  .frame-stage {
    flex: 1;
    height: 100%;
    display: flex;
    justify-content: center;
    align-items: flex-start;
    padding: 16px;
    box-sizing: border-box;
    overflow: hidden;
    background: var(--color-bg-canvas, #eceae4);
    background-image: radial-gradient(circle at 1px 1px, rgba(0, 0, 0, 0.035) 1px, transparent 0);
    background-size: 20px 20px;
  }

  .frame-shell {
    position: relative;
    flex-shrink: 0;
    overflow: hidden;
    border-radius: 14px;
    background: #fff;
    box-shadow:
      0 0 0 1px rgba(0, 0, 0, 0.05),
      0 4px 12px rgba(0, 0, 0, 0.06),
      0 18px 48px rgba(0, 0, 0, 0.08);
    transition: width 250ms ease-out;
  }

  .frame-shell.device-frame {
    border-radius: 22px;
  }

  iframe {
    display: block;
    border: 0;
    transform-origin: top left;
    background: #fff;
  }

  .frame-loading {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    background: rgba(255, 255, 255, 0.85);
    color: var(--color-text-muted, #6b7280);
    font-size: 13px;
    font-weight: 500;
  }

  .frame-loading :global(.spin) {
    animation: frame-spin 0.9s linear infinite;
  }

  @keyframes frame-spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
