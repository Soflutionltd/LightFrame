<!--
  LIGHTFRAME - Nouvelle version installée
  Bannière discrète : rien n'est rechargé de force ; le bouton attend que la saisie soit enregistrée.
  La croix la ferme sans mettre à jour : la cloche de la barre du haut la rouvre.
-->
<script lang="ts">
  import { updated } from '$app/state';
  import { Loader2, RefreshCw, X } from '#lib/components/icons.js';
  import { ui } from '#lib/stores/ui.svelte.js';
  import { hasUnsavedWork } from '#lib/utils/unsaved-work.svelte.js';
  import { m } from '#lib/paraglide/messages.js';

  let waiting = $derived(hasUnsavedWork());
</script>

{#if updated.current && !ui.updatePromptDismissed}
  <div class="update-banner" role="status">
    <span>{m.app_update_ready()}</span>
    <button type="button" disabled={waiting} onclick={() => location.reload()}>
      {#if waiting}
        <Loader2 size={14} class="update-spin" aria-hidden="true" />
        {m.app_update_wait_save()}
      {:else}
        <RefreshCw size={14} aria-hidden="true" />
        {m.app_update_reload()}
      {/if}
    </button>
    <button type="button" class="dismiss" aria-label={m.common_close()} title={m.common_close()} onclick={() => ui.dismissUpdatePrompt()}>
      <X size={14} aria-hidden="true" />
    </button>
  </div>
{/if}

<style>
  .update-banner {
    position: fixed;
    left: 50%;
    bottom: 20px;
    transform: translateX(-50%);
    z-index: var(--z-toast);
    display: flex;
    align-items: center;
    gap: 12px;
    max-width: calc(100vw - 32px);
    padding: 10px 8px 10px 16px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    background: var(--color-bg-primary);
    box-shadow: var(--shadow-lg);
    color: var(--color-text-primary);
    font-size: 0.875rem;
  }

  button:not(.dismiss) {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
    min-height: 32px;
    padding: 0 12px;
    border: none;
    border-radius: var(--radius-md);
    background: var(--color-primary);
    color: var(--color-on-primary);
    font: inherit;
    font-weight: 500;
    cursor: pointer;
  }

  .dismiss {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    width: 28px;
    height: 28px;
    margin-left: -4px;
    border: none;
    border-radius: var(--radius-full);
    background: transparent;
    color: var(--color-text-muted);
    cursor: pointer;
    transition: background-color var(--transition-fast), color var(--transition-fast);
  }

  .dismiss:hover {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  button:disabled {
    opacity: 0.6;
    cursor: wait;
  }

  :global(.update-spin) {
    animation: update-spin 0.8s linear infinite;
  }

  @keyframes update-spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
