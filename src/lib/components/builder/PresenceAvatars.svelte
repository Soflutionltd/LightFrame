<!--
  LIGHTFRAME - Personnes présentes dans la page
  Une pastille par personne, à sa couleur. Un clic mène au bloc qu'elle a sélectionné.
-->
<script lang="ts">
  import type { Peer } from '#lib/collab/protocol.js';
  import { initials, peerHex } from '#lib/collab/presence.js';
  import { m } from '#lib/paraglide/messages.js';

  const SHOWN = 4;

  let {
    peers,
    blockName,
    onlocate
  }: {
    peers: Peer[];
    /** Nom du bloc sélectionné par la personne, ou null s'il n'existe plus. */
    blockName: (blockId: string) => string | null;
    onlocate: (blockId: string) => void;
  } = $props();

  let shown = $derived(peers.slice(0, SHOWN));
  let hidden = $derived(peers.slice(SHOWN));

  function labelOf(peer: Peer): string {
    const block = peer.block ? blockName(peer.block) : null;
    return block ? m.collab_peer_on_block({ name: peer.name, block }) : m.collab_peer_here({ name: peer.name });
  }
</script>

{#if peers.length > 0}
  <ul class="peers" aria-label={m.collab_peers_label()}>
    {#each shown as peer (peer.clientId)}
      {@const label = labelOf(peer)}
      <li>
        <button
          type="button"
          class="peer"
          style="--peer-color: {peerHex(peer)};"
          title={label}
          aria-label={label}
          disabled={!peer.block || blockName(peer.block) === null}
          onclick={() => peer.block && onlocate(peer.block)}
        >
          {initials(peer.name)}
        </button>
      </li>
    {/each}
    {#if hidden.length > 0}
      <li>
        <span class="peer more" title={hidden.map(labelOf).join('\n')}>
          {m.collab_peers_more({ count: hidden.length })}
        </span>
      </li>
    {/if}
  </ul>
{/if}

<style>
  .peers {
    display: flex;
    align-items: center;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .peers li + li {
    margin-left: -6px;
  }

  .peer {
    width: 28px;
    height: 28px;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    border: 2px solid var(--panel-bg);
    border-radius: var(--radius-full, 999px);
    background: var(--peer-color);
    color: white;
    font-size: 11px;
    font-weight: 600;
    line-height: 1;
    cursor: pointer;
    transition: transform var(--transition-fast, 120ms ease);
  }

  .peer:disabled {
    cursor: default;
    opacity: 1;
  }

  .peer:not(:disabled):hover,
  .peer:focus-visible {
    transform: translateY(-1px);
  }

  .peer:focus-visible {
    outline: 2px solid var(--color-selection);
    outline-offset: 1px;
  }

  .peer.more {
    background: var(--color-bg-tertiary);
    color: var(--color-text-secondary);
    cursor: default;
  }

  @media (prefers-reduced-motion: reduce) {
    .peer {
      transition: none;
    }
  }
</style>
