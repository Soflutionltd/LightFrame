<!--
  LIGHTFRAME - Toast Container
  Renders global toasts from the ui store. Mounted once (root layout).
-->
<script lang="ts">
  import { ui } from '#lib/stores/ui.svelte.js';
  import { CircleCheck, CircleAlert, TriangleAlert, Info, X } from '#lib/components/icons.js';
  import { m } from '#lib/paraglide/messages.js';

  const icons = {
    success: CircleCheck,
    error: CircleAlert,
    warning: TriangleAlert,
    info: Info
  } as const;
</script>

{#if ui.toasts.length}
  <div class="toast-stack" role="region" aria-label={m.common_notifications()} aria-live="polite">
    {#each ui.toasts as toast (toast.id)}
      {@const Icon = icons[toast.type]}
      <div class="toast toast-{toast.type}" role="status">
        <span class="toast-icon"><Icon size={18} /></span>
        <span class="toast-message">{toast.message}</span>
        <button
          type="button"
          class="toast-close"
          aria-label={m.common_dismiss()}
          onclick={() => ui.removeToast(toast.id)}
        >
          <X size={15} />
        </button>
      </div>
    {/each}
  </div>
{/if}

<style>
  .toast-stack {
    position: fixed;
    bottom: 24px;
    right: 24px;
    z-index: var(--z-toast);
    display: flex;
    flex-direction: column;
    gap: 10px;
    max-width: min(380px, calc(100vw - 32px));
    pointer-events: none;
  }

  .toast {
    pointer-events: auto;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px 14px;
    background: var(--glass-bg-active);
    border: 1px solid var(--glass-border);
    border-radius: var(--radius-xl);
    box-shadow: var(--shadow-lg), inset 0 1px 0 var(--glass-highlight);
    animation: toastIn 200ms cubic-bezier(0.16, 1, 0.3, 1);
    -webkit-backdrop-filter: blur(40px) saturate(190%);
    backdrop-filter: blur(40px) saturate(190%);
  }

  .toast-icon {
    display: flex;
    flex-shrink: 0;
  }

  .toast-success .toast-icon {
    color: var(--color-success);
  }
  .toast-error .toast-icon {
    color: var(--color-error);
  }
  .toast-warning .toast-icon {
    color: var(--color-warning);
  }
  .toast-info .toast-icon {
    color: var(--color-info);
  }

  .toast-message {
    flex: 1;
    font-size: 13.5px;
    font-weight: 500;
    color: var(--color-text-primary);
    line-height: 1.4;
  }

  .toast-close {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border: none;
    background: transparent;
    border-radius: var(--radius-sm);
    color: var(--color-text-muted);
    cursor: pointer;
    transition: all var(--transition-fast);
  }

  .toast-close:hover {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  @keyframes toastIn {
    from {
      opacity: 0;
      transform: translateY(8px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }
</style>
