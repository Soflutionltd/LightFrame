<!--
  LIGHTFRAME - Confirmation de publication
  Rappelle que le contenu part en ligne tout de suite et nomme tous ceux qui l'ont
  modifié depuis la dernière publication. « Publier plus tard » programme la mise en ligne.
-->
<script lang="ts">
  import { tick } from 'svelte';
  import { avatarHexFor, formatNames, initials } from '#lib/collab/presence.js';
  import { Clock, Loader2, Upload } from '#lib/components/icons.js';
  import { getLocale } from '#lib/i18n.js';
  import { m } from '#lib/paraglide/messages.js';
  import type { PageEditor } from '#lib/types/page.js';
  import { fromLocalInput, toLocalInput } from '#lib/utils/publish-date.js';

  let {
    open,
    editors,
    busy,
    scheduledAt = null,
    onconfirm,
    onschedule,
    onunschedule,
    oncancel
  }: {
    open: boolean;
    /** Comptes à nommer ; vide quand la liste n'a pas pu être lue. */
    editors: PageEditor[];
    busy: boolean;
    /** Mise en ligne déjà programmée (ISO), ou null. */
    scheduledAt?: string | null;
    onconfirm: () => void;
    /** Programme la mise en ligne à cette date (ISO). */
    onschedule: (at: string) => void;
    onunschedule: () => void;
    oncancel: () => void;
  } = $props();

  let dialog = $state<HTMLDialogElement>();
  let later = $state(false);
  /** Fuseau du navigateur : l'heure saisie y est lue (lu après l'hydratation, il diffère du serveur). */
  let timeZone = $state('');
  $effect(() => {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  });
  let when = $state('');
  let scheduledLabel = $derived(
    scheduledAt
      ? new Intl.DateTimeFormat(getLocale(), { dateStyle: 'long', timeStyle: 'short' }).format(new Date(scheduledAt))
      : ''
  );
  /** Pas avant la minute qui vient : le champ propose d'emblée une heure valable. */
  let minWhen = $derived(open ? toLocalInput(new Date(Date.now() + 120_000).toISOString()) : '');

  $effect(() => {
    if (!open) return;
    later = false;
    when = scheduledAt ? toLocalInput(scheduledAt) : toLocalInput(new Date(Date.now() + 3600_000).toISOString());
  });

  function schedule(event: SubmitEvent) {
    event.preventDefault();
    const at = fromLocalInput(when);
    if (at) onschedule(at);
  }

  let confirmButton = $state<HTMLButtonElement>();
  /** Délai après l'ouverture pendant lequel « Publier » ne répond pas : une touche Entrée encore enfoncée ne met rien en ligne. */
  const ARMING_MS = 500;
  let armedAt = 0;

  function confirmWhenArmed() {
    if (performance.now() < armedAt) return;
    onconfirm();
  }

  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      armedAt = performance.now() + ARMING_MS;
      // Entrée met en ligne : le curseur part sur l'action attendue, pas sur « Plus tard ». Après
      // le rendu, car la fenêtre rouverte revient d'abord de l'écran de programmation.
      void tick().then(() => confirmButton?.focus());
    } else if (!open && dialog.open) dialog.close();
  });
</script>

<dialog
  bind:this={dialog}
  class="confirm"
  aria-labelledby="publish-confirm-title"
  oncancel={(e) => {
    e.preventDefault();
    if (!busy) oncancel();
  }}
  onclick={(e) => {
    if (e.target === dialog && !busy) oncancel();
  }}
>
  <div class="body">
    <h2 id="publish-confirm-title">{later ? m.pub_later() : m.pub_confirm_title()}</h2>
    <p>{later ? m.pub_schedule_body() : m.pub_confirm_body()}</p>
    {#if editors.length > 0}
      <p class="editors">
        <span class="pub-avatars" aria-hidden="true">
          {#each editors.slice(0, 4) as editor (editor.id)}
            <span class="pub-avatar" style="--avatar-color: {avatarHexFor(editor.id)};" title={editor.name}>
              {initials(editor.name)}
            </span>
          {/each}
        </span>
        <span>{m.pub_confirm_editors({ names: formatNames(editors.map((editor) => editor.name)) })}</span>
      </p>
    {/if}
    {#if scheduledAt}
      <div class="scheduled" role="status">
        <Clock size={15} />
        <span>{m.pub_scheduled_for({ date: scheduledLabel })}</span>
        <button type="button" class="link" onclick={onunschedule} disabled={busy}>{m.pub_unschedule()}</button>
      </div>
    {/if}
  </div>
  {#if later}
    <form class="later" onsubmit={schedule}>
      <label for="publish-at">{m.pub_schedule_label()}{#if timeZone}<span class="zone">({timeZone})</span>{/if}</label>
      <input id="publish-at" type="datetime-local" bind:value={when} min={minWhen} required />
      <div class="actions">
        <button type="button" class="btn ghost" onclick={() => (later = false)} disabled={busy}>{m.common_cancel()}</button>
        <button type="submit" class="btn primary" disabled={busy || !when}>
          {#if busy}<Loader2 size={15} class="spin" />{:else}<Clock size={15} />{/if}
          {m.pub_schedule_action()}
        </button>
      </div>
    </form>
  {:else}
    <div class="actions">
      <button type="button" class="btn ghost later-toggle" onclick={() => (later = true)} disabled={busy}>
        <Clock size={15} />
        {m.pub_later()}
      </button>
      <button type="button" class="btn ghost" onclick={oncancel} disabled={busy}>{m.common_cancel()}</button>
      <button type="button" class="btn primary" bind:this={confirmButton}
        onclick={confirmWhenArmed}
        onkeydown={(e) => {
          // Une touche maintenue se répète : elle ne vaut pas un accord.
          if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
        }}
        disabled={busy}
      >
        {#if busy}<Loader2 size={15} class="spin" />{:else}<Upload size={15} />{/if}
        {m.pub_confirm_action()}
      </button>
    </div>
  {/if}
</dialog>

<style>
  .confirm {
    width: min(440px, calc(100vw - 32px));
    /* La remise à zéro globale retire la marge automatique qui centre une boîte modale. */
    margin: auto;
    padding: 0;
    border: 1px solid var(--color-border-hover);
    border-radius: var(--radius-xl);
    background: var(--color-bg-solid, #ffffff);
    color: var(--color-text-primary);
    box-shadow: var(--shadow-xl);
  }

  .confirm::backdrop {
    background: rgba(10, 12, 16, 0.32);
  }

  .body {
    padding: 22px 22px 6px;
  }

  h2 {
    margin: 0 0 8px;
    font-size: 16px;
    font-weight: 700;
  }

  p {
    margin: 0 0 12px;
    font-size: 14px;
    line-height: 1.5;
    color: var(--color-text-secondary);
  }

  .editors {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--color-text-primary);
  }

  .pub-avatars {
    display: inline-flex;
    align-items: center;
    flex-shrink: 0;
  }

  .pub-avatar {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--avatar-color);
    color: #ffffff;
    font-size: 10px;
    font-weight: 700;
    border: 1.5px solid var(--color-bg-primary);
  }

  .pub-avatar + .pub-avatar {
    margin-left: -6px;
  }

  .scheduled {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 8px;
    margin: 0 0 12px;
    padding: 10px 12px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    font-size: 13px;
    color: var(--color-text-primary);
  }

  .link {
    padding: 0;
    border: 0;
    background: none;
    color: var(--color-primary);
    font: inherit;
    font-weight: 600;
    text-decoration: underline;
    cursor: pointer;
  }

  .link:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .later {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .later label {
    padding: 0 22px;
    font-size: 13px;
    font-weight: 600;
  }

  .later input {
    margin: 0 22px;
    min-height: 40px;
    padding: 8px 10px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-bg-primary);
    color: var(--color-text-primary);
    font: inherit;
    font-size: 14px;
  }

  .zone {
    margin-left: 0.4em;
    font-weight: 400;
    color: var(--color-text-secondary);
  }

  .later-toggle {
    margin-right: auto;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
    padding: 12px 22px 20px;
  }

  .btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 36px;
    padding: 8px 14px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-bg-primary);
    color: var(--color-text-primary);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }

  .btn:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .btn.primary {
    border-color: var(--color-primary);
    background: var(--color-primary);
    color: var(--color-on-primary);
  }

  .btn:focus-visible {
    outline: 2px solid var(--color-selection);
    outline-offset: 2px;
  }

  .btn :global(.spin) {
    animation: spin 1s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .btn :global(.spin) {
      animation: none;
    }
  }
</style>
