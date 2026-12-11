<!--
  LIGHTFRAME - Boîte de confirmation globale de l'administration.
  Focus clavier sécurisé :
    - action destructrice (`tone === 'danger'`) : focus initial sur « Annuler » (Entrée annule) ;
    - action réversible (`tone === 'default'`) : focus initial sur « Confirmer » avec délai d'armement.
-->
<script lang="ts">
  import { tick } from 'svelte';
  import { ui } from '#lib/stores/ui.svelte.js';
  import { m } from '#lib/paraglide/messages.js';

  const ARMING_MS = 400;

  let dialog = $state<HTMLDialogElement>();
  let cancelButton = $state<HTMLButtonElement>();
  let confirmButton = $state<HTMLButtonElement>();
  let armedAt = 0;

  let req = $derived(ui.confirmRequest);

  function accept() {
    if (req?.tone === 'default' && performance.now() < armedAt) return;
    ui.resolveConfirm(true);
  }

  function dismiss() {
    ui.resolveConfirm(false);
  }

  $effect(() => {
    if (!dialog) return;
    if (req && !dialog.open) {
      dialog.showModal();
      armedAt = performance.now() + ARMING_MS;
      const target = req.tone === 'danger' ? 'cancel' : 'confirm';
      void tick().then(() => {
        if (target === 'cancel') cancelButton?.focus();
        else confirmButton?.focus();
      });
    } else if (!req && dialog.open) {
      dialog.close();
    }
  });
</script>

<dialog
  bind:this={dialog}
  class="lf-confirm"
  aria-labelledby="lf-confirm-title"
  aria-describedby="lf-confirm-message"
  oncancel={(event) => {
    event.preventDefault();
    dismiss();
  }}
  onclick={(event) => {
    if (event.target === dialog) dismiss();
  }}
>
  {#if req}
    <div class="lf-confirm-body">
      <h2 id="lf-confirm-title">
        {req.title ?? (req.tone === 'danger' ? m.confirm_delete_title() : m.confirm_action_title())}
      </h2>
      <p id="lf-confirm-message">{req.message}</p>
    </div>
    <div class="lf-confirm-actions">
      <button type="button" class="lf-btn-cancel" bind:this={cancelButton} onclick={dismiss}>
        {req.cancelLabel ?? m.common_cancel()}
      </button>
      <button
        type="button"
        class={req.tone === 'danger' ? 'lf-btn-danger' : 'lf-btn-primary'}
        bind:this={confirmButton}
        onclick={accept}
      >
        {req.confirmLabel ?? (req.tone === 'danger' ? m.common_delete() : m.common_confirm())}
      </button>
    </div>
  {/if}
</dialog>

<style>
  .lf-confirm {
    width: min(440px, calc(100vw - 32px));
    padding: 0;
    border: 1px solid var(--color-border);
    border-radius: 16px;
    background: var(--color-bg-primary);
    color: var(--color-text-primary);
    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.32);
    margin: auto;
  }

  .lf-confirm::backdrop {
    background: rgba(0, 0, 0, 0.5);
    backdrop-filter: blur(2px);
  }

  .lf-confirm-body {
    padding: 22px 24px 16px;
  }

  .lf-confirm-body h2 {
    margin: 0 0 8px;
    font-size: 16px;
    font-weight: 700;
    letter-spacing: -0.01em;
    color: var(--color-text-primary);
  }

  .lf-confirm-body p {
    margin: 0;
    font-size: 14px;
    line-height: 1.55;
    color: var(--color-text-secondary);
    white-space: pre-line;
  }

  .lf-confirm-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding: 14px 24px 18px;
    border-top: 1px solid var(--color-border-light, var(--color-border));
  }

  .lf-confirm-actions button {
    min-height: 36px;
    padding: 0 16px;
    border-radius: 10px;
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition: all var(--transition-fast);
  }

  .lf-confirm-actions button:focus-visible {
    outline: 2px solid var(--color-border-focus);
    outline-offset: 2px;
  }

  .lf-btn-cancel {
    border: 1px solid var(--color-border);
    background: var(--color-bg-primary);
    color: var(--color-text-primary);
  }

  .lf-btn-cancel:hover {
    background: var(--color-bg-secondary);
  }

  .lf-btn-primary {
    border: 1px solid var(--color-text-primary);
    background: var(--color-text-primary);
    color: var(--color-bg-primary);
  }

  .lf-btn-primary:hover {
    opacity: 0.9;
  }

  .lf-btn-danger {
    border: 1px solid var(--color-error, #dc2626);
    background: var(--color-error, #dc2626);
    color: #ffffff;
  }

  .lf-btn-danger:hover {
    filter: brightness(0.92);
  }
</style>
