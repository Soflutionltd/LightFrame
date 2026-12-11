<!--
  LIGHTFRAME — Fenêtre de mise à jour manuelle.
  Ouverte depuis le bouton de la barre supérieure ou la bannière de la page Extensions.
  Permet de lancer la mise à jour d'un clic (flotte ou jeton enregistré), via un jeton Cloudflare
  ponctuel ou mémorisé au choix, ou manuellement par téléchargement de l'archive officielle signée.
-->
<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { ui } from '#lib/stores/ui.svelte.js';
  import {
    Check,
    CircleAlert,
    CircleCheck,
    Copy,
    Download,
    ExternalLink,
    KeyRound,
    Loader2,
    X
  } from '#lib/components/icons.js';
  import { m } from '#lib/paraglide/messages.js';
  import { cloudflareTokenTemplateUrl } from '#lib/utils/cloudflare-token-url.js';
  import { buildManualUpdateCommand, type AdminUpdateSummary } from '#lib/utils/manual-update.js';

  let {
    siteId,
    basePath
  }: {
    siteId: string;
    basePath: string;
  } = $props();

  let panel = $state<HTMLDivElement | null>(null);
  let opener: HTMLElement | null = null;

  let token = $state('');
  let accountId = $state('');
  let workerName = $state('');
  let rememberToken = $state(false);
  let submitting = $state(false);
  let errorText = $state<string | null>(null);
  let successText = $state<string | null>(null);
  let tokenSavedNotice = $state(false);
  let copiedCommand = $state(false);

  let summary = $derived<AdminUpdateSummary | null>(ui.adminUpdateSummary);
  let latest = $derived(summary?.latest ?? null);
  let kind = $derived(summary?.kind ?? null);
  let activeRun = $derived(summary?.activeRun ?? null);
  let isManualMode = $derived(summary?.mode === 'manual');
  let selfConfig = $derived(summary?.selfUpdateConfig ?? null);
  let manualCommand = $derived(latest ? buildManualUpdateCommand(latest.version) : '');

  const kindLabels = {
    patch: () => m.upd_kind_patch(),
    minor: () => m.upd_kind_minor(),
    major: () => m.upd_kind_major()
  } as const;

  // Pré-remplit compte / Worker depuis la config connue sans écraser une saisie en cours.
  $effect(() => {
    if (!ui.manualUpdateOpen) return;
    if (!accountId && selfConfig?.accountId) accountId = selfConfig.accountId;
    if (!workerName && selfConfig?.workerName) workerName = selfConfig.workerName;
  });

  // Gestion du focus et nettoyage du jeton en mémoire à la fermeture.
  $effect(() => {
    if (!ui.manualUpdateOpen) {
      token = '';
      rememberToken = false;
      errorText = null;
      successText = null;
      tokenSavedNotice = false;
      copiedCommand = false;
      opener?.focus();
      opener = null;
      return;
    }
    if (!panel) return;
    if (!opener && document.activeElement instanceof HTMLElement) opener = document.activeElement;
    panel.focus();
  });

  // Rafraîchit l'état toutes les 10 s tant qu'une mise à jour tourne.
  $effect(() => {
    if (!ui.manualUpdateOpen || !activeRun || !siteId) return;
    const timer = setInterval(() => {
      void refreshSummary();
    }, 10000);
    return () => clearInterval(timer);
  });

  async function refreshSummary() {
    if (!siteId) return;
    try {
      const res = await fetch(`/api/sites/${encodeURIComponent(siteId)}/updates`);
      if (!res.ok) return;
      const body = (await res.json()) as { summary?: AdminUpdateSummary | null };
      if ('summary' in body) {
        ui.setAdminUpdateSummary(body.summary ?? null);
      }
    } catch {
      // Erreur réseau transitoire : le prochain cycle réessaiera.
    }
  }

  async function triggerUpdate(payload: Record<string, unknown> = {}) {
    if (!siteId || submitting || activeRun) return;
    submitting = true;
    errorText = null;
    successText = null;
    tokenSavedNotice = false;

    try {
      const res = await fetch(`/api/sites/${encodeURIComponent(siteId)}/updates`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        requested?: string;
        savedToken?: boolean;
        summary?: AdminUpdateSummary | null;
      };

      if (!res.ok) {
        errorText = body.error || m.upd_err_status({ status: res.status });
        return;
      }

      token = '';
      rememberToken = false;
      if (body.requested) {
        successText = m.upd_modal_success({ version: body.requested });
      }
      if (body.savedToken) {
        tokenSavedNotice = true;
      }
      if ('summary' in body) {
        ui.setAdminUpdateSummary(body.summary ?? null);
      }
      await invalidateAll();
    } catch (error) {
      errorText = error instanceof Error ? error.message : String(error);
    } finally {
      submitting = false;
    }
  }

  async function handleDirectUpdate() {
    if (!latest || !summary) return;
    if (summary.mode === 'self') {
      const confirmed = await ui.confirm({
        title: m.upd_modal_title(),
        message: m.upd_confirm({ version: latest.version }),
        confirmLabel: m.upd_update_now(),
        tone: 'default'
      });
      if (!confirmed) return;
    }
    await triggerUpdate({});
  }

  async function handleOneShotSubmit(event: SubmitEvent) {
    event.preventDefault();
    if (!latest) return;
    const confirmed = await ui.confirm({
      title: m.upd_modal_title(),
      message: m.upd_confirm({ version: latest.version }),
      confirmLabel: m.upd_update_now(),
      tone: 'default'
    });
    if (!confirmed) return;
    await triggerUpdate({
      token: token.trim(),
      accountId: accountId.trim() || undefined,
      workerName: workerName.trim() || undefined,
      remember: rememberToken
    });
  }

  async function copyCommand() {
    if (!manualCommand) return;
    try {
      await navigator.clipboard.writeText(manualCommand);
      copiedCommand = true;
      setTimeout(() => {
        copiedCommand = false;
      }, 2000);
    } catch {
      copiedCommand = false;
    }
  }

  /** Échap ferme ; Tab reste dans la fenêtre tant qu'elle est ouverte. */
  function onKeydown(event: KeyboardEvent) {
    if (!ui.manualUpdateOpen || !panel) return;
    if (event.key === 'Escape') {
      ui.closeManualUpdate();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = [
      ...panel.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'
      )
    ];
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

{#if ui.manualUpdateOpen && summary && (latest || activeRun)}
  <div
    class="mu-backdrop"
    role="presentation"
    onclick={(e) => {
      if (e.target === e.currentTarget) ui.closeManualUpdate();
    }}
  >
    <div
      class="mu-panel"
      role="dialog"
      tabindex="-1"
      aria-modal="true"
      aria-labelledby="mu-title"
      bind:this={panel}
    >
      <div class="mu-head">
        <span class="mu-icon" aria-hidden="true">
          {#if activeRun}
            <Loader2 size={20} class="spin" />
          {:else}
            <Download size={20} weight="duotone" />
          {/if}
        </span>
        <div class="mu-heading">
          <div class="mu-title-row">
            <h2 id="mu-title">{activeRun ? m.upd_modal_running_title() : m.upd_modal_title()}</h2>
            {#if kind}
              <span class="mu-kind" class:is-major={kind === 'major'}>{kindLabels[kind]()}</span>
            {/if}
          </div>
          {#if latest}
            <p>{m.upd_modal_subtitle({ installed: summary.installed, latest: latest.version })}</p>
          {/if}
        </div>
        <button
          type="button"
          class="mu-close"
          aria-label={m.common_close()}
          onclick={() => ui.closeManualUpdate()}
        >
          <X size={18} />
        </button>
      </div>

      <div class="mu-body">
        {#if errorText}
          <p class="mu-notice is-error" role="alert">
            <CircleAlert size={16} />
            <span>{errorText}</span>
          </p>
        {/if}

        {#if successText}
          <p class="mu-notice is-success" role="status">
            <CircleCheck size={16} />
            <span>{successText}</span>
          </p>
        {/if}

        {#if tokenSavedNotice}
          <p class="mu-notice is-success" role="status">
            <KeyRound size={15} />
            <span>{m.upd_modal_token_saved()}</span>
          </p>
        {/if}

        {#if activeRun}
          <div class="mu-running" role="status">
            <Loader2 size={18} class="spin" />
            <p>{m.upd_modal_running_text()}</p>
          </div>
        {/if}

        {#if summary.latestNotes && latest}
          <details class="mu-notes" open>
            <summary>{m.upd_notes_title({ version: latest.version })}</summary>
            <ul class="mu-notes-list">
              {#each summary.latestNotes.items as item (item.title)}
                <li>
                  <strong>{item.title}</strong>
                  <span>{item.text}</span>
                </li>
              {/each}
            </ul>
          </details>
        {:else if latest?.notes}
          <details class="mu-notes">
            <summary>{m.upd_notes_title({ version: latest.version })}</summary>
            <p class="mu-notes-body">{latest.notes}</p>
          </details>
        {/if}

        {#if latest && !activeRun}
          {#if !isManualMode}
            <section class="mu-section">
              <p class="mu-hint">
                {summary.autoUpdate ? m.upd_modal_direct_auto_hint() : m.upd_modal_direct_hint()}
              </p>
              <button
                type="button"
                class="mu-btn-primary"
                disabled={submitting}
                onclick={handleDirectUpdate}
              >
                {#if submitting}
                  <Loader2 size={16} class="spin" />
                  <span>{m.upd_in_progress()}</span>
                {:else}
                  <Download size={16} />
                  <span>{m.upd_update_now()}</span>
                {/if}
              </button>
            </section>
          {:else}
            <section class="mu-section">
              <div class="mu-section-head">
                <h3><KeyRound size={15} /> {m.upd_modal_oneshot_title()}</h3>
                <a
                  class="mu-external"
                  href={cloudflareTokenTemplateUrl(selfConfig?.workerName || workerName)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {m.extp_token_create_link()}
                  <ExternalLink size={12} />
                </a>
              </div>
              <p class="mu-hint">{m.upd_modal_oneshot_intro({ version: latest.version })}</p>

              <form class="mu-form" onsubmit={handleOneShotSubmit}>
                <label class="mu-field">
                  <span>{m.extp_token_label()}</span>
                  <input
                    type="password"
                    bind:value={token}
                    placeholder={m.extp_token_placeholder()}
                    required
                    autocomplete="new-password"
                    spellcheck="false"
                  />
                </label>

                {#if !selfConfig?.hasEnvAccountId}
                  <label class="mu-field">
                    <span>{m.extp_token_account_label()}</span>
                    <input
                      type="text"
                      bind:value={accountId}
                      required
                      autocomplete="off"
                      spellcheck="false"
                    />
                  </label>
                {/if}

                {#if !selfConfig?.hasEnvWorkerName}
                  <label class="mu-field">
                    <span>{m.extp_token_worker_label()}</span>
                    <input
                      type="text"
                      bind:value={workerName}
                      required
                      autocomplete="off"
                      spellcheck="false"
                    />
                  </label>
                {/if}

                {#if summary.writable}
                  <label class="mu-checkbox">
                    <input type="checkbox" bind:checked={rememberToken} />
                    <span>
                      <strong>{m.upd_modal_remember_label()}</strong>
                      <small>{m.upd_modal_remember_hint()}</small>
                    </span>
                  </label>
                {/if}

                <button type="submit" class="mu-btn-primary" disabled={submitting || !token.trim()}>
                  {#if submitting}
                    <Loader2 size={16} class="spin" />
                    <span>{m.upd_in_progress()}</span>
                  {:else}
                    <Download size={16} />
                    <span>{m.upd_update_now()}</span>
                  {/if}
                </button>
              </form>
            </section>

            <details class="mu-fallback">
              <summary>{m.upd_modal_fallback_title()}</summary>
              <p class="mu-hint">{m.upd_modal_fallback_intro()}</p>
              <div class="mu-fallback-links">
                <a
                  class="mu-btn-secondary"
                  href={latest.archiveUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Download size={14} />
                  <span>{m.upd_modal_download_zip({ file: latest.archiveName })}</span>
                </a>
                <a
                  class="mu-external"
                  href={latest.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {m.upd_modal_view_release()}
                  <ExternalLink size={12} />
                </a>
              </div>
              <div class="mu-command-box">
                <code>{manualCommand}</code>
                <button
                  type="button"
                  class="mu-copy-btn"
                  onclick={copyCommand}
                  aria-label={copiedCommand ? m.upd_modal_copied() : m.upd_modal_copy_cmd()}
                >
                  {#if copiedCommand}
                    <Check size={14} />
                    <span>{m.upd_modal_copied()}</span>
                  {:else}
                    <Copy size={14} />
                    <span>{m.upd_modal_copy_cmd()}</span>
                  {/if}
                </button>
              </div>
            </details>
          {/if}
        {/if}
      </div>

      {#if basePath}
        <div class="mu-foot">
          <a
            class="mu-foot-link"
            href="{basePath}/extensions"
            onclick={() => ui.closeManualUpdate()}
          >
            {m.upd_modal_manage_extensions()}
          </a>
        </div>
      {/if}
    </div>
  </div>
{/if}

<style>
  .mu-backdrop {
    position: fixed;
    inset: 0;
    z-index: var(--z-modal);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
    background: rgba(10, 12, 16, 0.36);
    animation: fadeIn 120ms ease;
  }

  .mu-panel {
    display: flex;
    flex-direction: column;
    width: 100%;
    max-width: 580px;
    max-height: min(760px, 100%);
    background: var(--color-bg-solid, #ffffff);
    border: 1px solid var(--color-border-hover);
    border-radius: var(--radius-2xl);
    box-shadow: var(--shadow-xl);
    overflow: hidden;
  }

  .mu-panel:focus {
    outline: none;
  }

  .mu-head {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 18px 20px;
    border-bottom: 1px solid var(--color-border);
  }

  .mu-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    flex-shrink: 0;
    border-radius: var(--radius-lg);
    background: var(--color-info-bg);
    color: var(--color-accent);
  }

  .mu-heading {
    flex: 1;
    min-width: 0;
  }

  .mu-title-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .mu-heading h2 {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .mu-heading p {
    margin: 2px 0 0;
    font-size: 13px;
    color: var(--color-text-secondary);
  }

  .mu-kind {
    padding: 2px 8px;
    border-radius: var(--radius-full);
    background: var(--color-info-bg);
    color: var(--color-accent);
    font-size: 11.5px;
    font-weight: 600;
  }

  .mu-kind.is-major {
    background: color-mix(in srgb, var(--color-warning, #f59e0b) 16%, transparent);
    color: var(--color-warning, #b45309);
  }

  .mu-close {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    margin-right: -6px;
    flex-shrink: 0;
    border: none;
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--color-text-muted);
    cursor: pointer;
  }

  .mu-close:hover {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .mu-body {
    overflow-y: auto;
    padding: 16px 20px 20px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .mu-notice {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    margin: 0;
    padding: 10px 12px;
    border-radius: var(--radius-md);
    font-size: 13px;
    line-height: 1.45;
  }

  .mu-notice.is-error {
    background: color-mix(in srgb, var(--color-danger, #ef4444) 12%, transparent);
    color: var(--color-danger, #b91c1c);
  }

  .mu-notice.is-success {
    background: color-mix(in srgb, var(--color-success, #22c55e) 12%, transparent);
    color: var(--color-success, #15803d);
  }

  .mu-running {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 12px 14px;
    border-radius: var(--radius-lg);
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
    font-size: 13.5px;
  }

  .mu-running p {
    margin: 0;
  }

  .mu-notes {
    padding: 12px 14px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    background: var(--color-bg-secondary);
  }

  .mu-notes summary {
    cursor: pointer;
    font-size: 13px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .mu-notes-list {
    margin: 10px 0 0;
    padding-left: 18px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 13px;
    line-height: 1.45;
    color: var(--color-text-secondary);
  }

  .mu-notes-list strong {
    color: var(--color-text-primary);
    margin-right: 4px;
  }

  .mu-notes-body {
    margin: 10px 0 0;
    font-size: 13px;
    line-height: 1.5;
    color: var(--color-text-secondary);
    white-space: pre-wrap;
  }

  .mu-section {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .mu-section-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .mu-section-head h3 {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .mu-hint {
    margin: 0;
    font-size: 13px;
    line-height: 1.5;
    color: var(--color-text-secondary);
  }

  .mu-external {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 12.5px;
    font-weight: 500;
    color: var(--color-accent);
    text-decoration: none;
  }

  .mu-external:hover {
    text-decoration: underline;
  }

  .mu-form {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .mu-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .mu-field span {
    font-size: 12.5px;
    font-weight: 500;
    color: var(--color-text-secondary);
  }

  .mu-field input {
    width: 100%;
    padding: 9px 12px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-bg-primary);
    color: var(--color-text-primary);
    font-size: 13.5px;
  }

  .mu-field input:focus {
    outline: 2px solid color-mix(in srgb, var(--color-accent) 35%, transparent);
    border-color: var(--color-accent);
  }

  .mu-checkbox {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 10px 12px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-bg-secondary);
    cursor: pointer;
  }

  .mu-checkbox input {
    margin-top: 2px;
    flex-shrink: 0;
  }

  .mu-checkbox span {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .mu-checkbox strong {
    font-size: 13px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .mu-checkbox small {
    font-size: 12px;
    line-height: 1.4;
    color: var(--color-text-secondary);
  }

  .mu-btn-primary {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    align-self: flex-start;
    padding: 9px 16px;
    border: none;
    border-radius: var(--radius-md);
    background: var(--color-accent);
    color: #ffffff;
    font-size: 13.5px;
    font-weight: 600;
    cursor: pointer;
    transition: opacity var(--transition-fast);
  }

  .mu-btn-primary:hover:not(:disabled) {
    opacity: 0.92;
  }

  .mu-btn-primary:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .mu-fallback {
    padding: 12px 14px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    background: var(--color-bg-secondary);
  }

  .mu-fallback summary {
    cursor: pointer;
    font-size: 13px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .mu-fallback .mu-hint {
    margin-top: 8px;
  }

  .mu-fallback-links {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
    margin-top: 10px;
  }

  .mu-btn-secondary {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 7px 12px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-bg-primary);
    color: var(--color-text-primary);
    font-size: 12.5px;
    font-weight: 500;
    text-decoration: none;
  }

  .mu-btn-secondary:hover {
    border-color: var(--color-border-hover);
    background: var(--color-bg-tertiary);
  }

  .mu-command-box {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    margin-top: 10px;
    padding: 10px 12px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-bg-primary);
  }

  .mu-command-box code {
    flex: 1;
    min-width: 0;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 12px;
    line-height: 1.5;
    color: var(--color-text-primary);
    word-break: break-all;
  }

  .mu-copy-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    flex-shrink: 0;
    padding: 5px 10px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm, 6px);
    background: var(--color-bg-secondary);
    color: var(--color-text-primary);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
  }

  .mu-copy-btn:hover {
    background: var(--color-bg-tertiary);
  }

  .mu-foot {
    display: flex;
    justify-content: flex-end;
    padding: 12px 20px;
    border-top: 1px solid var(--color-border);
    background: var(--color-bg-secondary);
  }

  .mu-foot-link {
    font-size: 12.5px;
    font-weight: 500;
    color: var(--color-text-secondary);
    text-decoration: none;
  }

  .mu-foot-link:hover {
    color: var(--color-text-primary);
    text-decoration: underline;
  }

  :global(.spin) {
    animation: muSpin 0.9s linear infinite;
  }

  @keyframes muSpin {
    from {
      transform: rotate(0deg);
    }
    to {
      transform: rotate(360deg);
    }
  }

  @keyframes fadeIn {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }
</style>
