<!--
  LIGHTFRAME - Nouveautés des mises à jour.
  Fenêtre ouverte par le bouton étoile, le tableau de bord ou la page Extensions, et d'elle-même
  une fois par compte après une mise à jour.
-->
<script lang="ts">
  import { untrack } from 'svelte';
  import { ui } from '#lib/stores/ui.svelte.js';
  import { Sparkles, X } from '#lib/components/icons.js';
  import { getLocale } from '#lib/i18n.js';
  import { m } from '#lib/paraglide/messages.js';
  import type { LocalizedReleaseNotes } from '#lib/release-notes/index.js';

  let {
    notes,
    installed,
    installedAt = null,
    unseen
  }: { notes: LocalizedReleaseNotes[]; installed: string; installedAt?: string | null; unseen: boolean } = $props();

  const dateFormat = new Intl.DateTimeFormat(getLocale(), { day: 'numeric', month: 'long', year: 'numeric' });
  const installedDateFormat = new Intl.DateTimeFormat(getLocale(), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
  /** Midi UTC : la date affichée ne recule pas d'un jour selon le fuseau. */
  const formatDate = (day: string) => dateFormat.format(new Date(`${day}T12:00:00Z`));
  function formatInstalledAt(iso: string | null): string | null {
    if (!iso) return null;
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? null : installedDateFormat.format(date);
  }
  let installedDateLabel = $derived(formatInstalledAt(installedAt));

  let panel = $state<HTMLDivElement | null>(null);
  /** Vrai dès que l'enregistrement serveur « version vue » a réussi pour la version courante. */
  let persistedVersion = '';
  let persisting = false;
  /** Élément qui avait le focus à l'ouverture, pour le lui rendre à la fermeture. */
  let opener: HTMLElement | null = null;

  function persistSeen() {
    const version = untrack(() => installed);
    if (!version) return;
    // Bloque aussitôt toute réouverture (retour de l'éditeur, changement de page, rechargement).
    ui.markWhatsNewSeen(version);
    if (persistedVersion === version || persisting) return;
    persisting = true;
    void fetch('/api/preferences', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({ key: 'whatsNewSeen', value: version })
    })
      .then((res) => {
        if (res.ok) persistedVersion = version;
      })
      .catch(() => undefined)
      .finally(() => {
        persisting = false;
      });
  }

  function dismiss() {
    persistSeen();
    ui.closeWhatsNew();
  }

  // Première visite après une mise à jour : la fenêtre s'ouvre d'elle-même, une seule fois.
  $effect(() => {
    const shouldAutoOpen = unseen && !ui.isWhatsNewSeen(installed);
    if (!shouldAutoOpen) return;
    untrack(() => {
      persistSeen();
      ui.openWhatsNew();
    });
  });

  $effect(() => {
    if (!ui.whatsNewOpen) {
      opener?.focus();
      opener = null;
      return;
    }
    if (!panel) return;
    if (!opener && document.activeElement instanceof HTMLElement) opener = document.activeElement;
    panel.focus();
    if (untrack(() => unseen)) persistSeen();
  });

  /** Échap ferme ; Tab reste dans la fenêtre tant qu'elle est ouverte. */
  function onKeydown(event: KeyboardEvent) {
    if (!ui.whatsNewOpen || !panel) return;
    if (event.key === 'Escape') {
      dismiss();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = [...panel.querySelectorAll<HTMLElement>('button, a[href]')];
    const first = focusable[0];
    const last = focusable.at(-1);
    if (!first || !last) return;
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === panel)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !panel.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  }
</script>

<svelte:window onkeydown={onKeydown} />

{#if ui.whatsNewOpen}
  <div
    class="wn-backdrop"
    role="presentation"
    onclick={(e) => {
      if (e.target === e.currentTarget) dismiss();
    }}
  >
    <div class="wn-panel" role="dialog" tabindex="-1" aria-modal="true" aria-labelledby="wn-title" bind:this={panel}>
      <div class="wn-head">
        <span class="wn-icon" aria-hidden="true"><Sparkles size={20} weight="duotone" /></span>
        <div class="wn-heading">
          <h2 id="wn-title">{m.wn_title()}</h2>
          <p>
            {m.wn_installed({ version: installed })}{#if installedDateLabel} · {m.wn_installed_on({ date: installedDateLabel })}{/if}
          </p>
        </div>
        <button type="button" class="wn-close" aria-label={m.common_close()} onclick={dismiss}>
          <X size={18} />
        </button>
      </div>

      <div class="wn-body">
        {#each notes as release, index (release.version)}
          <section class="wn-release" aria-labelledby="wn-{release.version}">
            <h3 id="wn-{release.version}">
              <span class="wn-version">{m.wn_version({ version: release.version })}</span>
              {#if index === 0}<span class="wn-badge">{m.wn_latest()}</span>{/if}
              {#if release.date}<span class="wn-date">{formatDate(release.date)}</span>{/if}
            </h3>
            <ul>
              {#each release.items as item (item.title)}
                <li>
                  <strong>{item.title}</strong>
                  <span>{item.text}</span>
                </li>
              {/each}
            </ul>
          </section>
        {:else}
          <p class="wn-empty">{m.wn_empty()}</p>
        {/each}
      </div>
    </div>
  </div>
{/if}

<style>
  .wn-backdrop {
    position: fixed;
    inset: 0;
    z-index: var(--z-modal);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    background: rgba(10, 12, 16, 0.32);
    animation: fadeIn 120ms ease;
  }

  .wn-panel {
    display: flex;
    flex-direction: column;
    width: 100%;
    max-width: 560px;
    max-height: min(720px, 100%);
    background: var(--color-bg-solid, #ffffff);
    border: 1px solid var(--color-border-hover);
    border-radius: var(--radius-2xl);
    box-shadow: var(--shadow-xl);
    overflow: hidden;
  }

  .wn-panel:focus {
    outline: none;
  }

  .wn-head {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 18px 20px;
    border-bottom: 1px solid var(--color-border);
  }

  .wn-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    flex-shrink: 0;
    border-radius: var(--radius-lg);
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .wn-heading {
    flex: 1;
    min-width: 0;
  }

  .wn-heading h2 {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .wn-heading p {
    margin: 2px 0 0;
    font-size: 13px;
    color: var(--color-text-secondary);
  }

  .wn-close {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    margin-right: -8px;
    flex-shrink: 0;
    border: none;
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--color-text-muted);
    cursor: pointer;
  }

  .wn-close:hover {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .wn-body {
    overflow-y: auto;
    padding: 8px 20px 20px;
  }

  .wn-release {
    padding: 16px 0;
    border-bottom: 1px solid var(--color-border);
  }

  .wn-release:last-child {
    border-bottom: none;
    padding-bottom: 0;
  }

  .wn-release h3 {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin: 0 0 12px;
    font-size: 14px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .wn-badge {
    padding: 2px 8px;
    border-radius: var(--radius-full);
    background: var(--color-info-bg);
    font-size: 11.5px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .wn-date {
    margin-left: auto;
    font-size: 12.5px;
    font-weight: 400;
    color: var(--color-text-secondary);
  }

  .wn-release ul {
    display: flex;
    flex-direction: column;
    gap: 12px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .wn-release li {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 13.5px;
    line-height: 1.55;
  }

  .wn-release li strong {
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .wn-release li span,
  .wn-empty {
    color: var(--color-text-secondary);
  }

  .wn-empty {
    margin: 16px 0 0;
    font-size: 13.5px;
  }

  @media (prefers-reduced-motion: reduce) {
    .wn-backdrop {
      animation: none;
    }
  }

  @media (max-width: 640px) {
    .wn-backdrop {
      align-items: flex-end;
      padding: 12px;
    }
  }
</style>
