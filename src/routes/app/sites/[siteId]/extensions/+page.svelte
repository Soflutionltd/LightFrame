<!--
  LIGHTFRAME — Extensions du site, façon WordPress.
  En tête : Lightframe (version, bandeau de mise à jour, réglage automatique).
  Dessous : les extensions, à activer ou désactiver ; l'historique des mises à jour en bas.
-->
<script lang="ts">
  import { page } from '$app/state';
  import { enhance } from '$app/forms';
  import { refreshAll } from '$app/navigation';
  import { AppTopbar } from '#lib/components/app/index.js';
  import { Box, CircleAlert, Download, Frame, ShoppingBag, Loader2, Plus } from '#lib/components/icons.js';
  import { hasExtension, type ExtensionId } from '#lib/extensions/index.js';
  import { getLocale } from '#lib/i18n.js';
  import { m } from '#lib/paraglide/messages.js';
  import { ui } from '#lib/stores/ui.svelte.js';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  type Filter = 'all' | 'active' | 'inactive';

  let siteId = $derived(page.params.siteId ?? '');
  let basePath = $derived(data.monoSite ? '/admin' : `/app/sites/${siteId}`);
  let pendingId = $state<ExtensionId | null>(null);
  let filter = $state<Filter>('all');
  let updating = $state(false);
  let savingAuto = $state(false);

  const icons: Record<ExtensionId, typeof Frame> = { gallery: Frame, shop: ShoppingBag };

  const kindLabels = {
    patch: m.upd_kind_patch,
    minor: m.upd_kind_minor,
    major: m.upd_kind_major
  } as const;

  const runLabels: Record<string, () => string> = {
    queued: m.upd_run_queued,
    in_progress: m.upd_run_in_progress,
    success: m.upd_run_success,
    failure: m.upd_run_failure,
    cancelled: m.upd_run_cancelled,
    skipped: m.upd_run_skipped
  };

  let dateFormat = $derived(
    new Intl.DateTimeFormat(getLocale(), { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  );

  let activeCount = $derived(data.catalog.filter((extension) => hasExtension(data.extensions, extension.id)).length);
  let visible = $derived(
    data.catalog.filter((extension) => {
      const active = hasExtension(data.extensions, extension.id);
      return filter === 'all' || (filter === 'active' ? active : !active);
    })
  );
  let filters = $derived([
    { id: 'all' as const, label: m.extp_filter_all({ count: data.catalog.length }) },
    { id: 'active' as const, label: m.extp_filter_active({ count: activeCount }) },
    { id: 'inactive' as const, label: m.extp_filter_inactive({ count: data.catalog.length - activeCount }) }
  ]);

  type UpdateInfo = Awaited<PageData['updates']>;

  // Les infos de mise à jour arrivent après l'affichage ; la dernière réponse reste visible
  // pendant qu'un rafraîchissement en demande une nouvelle.
  let updates = $state<UpdateInfo | null>(null);
  $effect(() => {
    const pending = data.updates;
    let current = true;
    void pending.then((info) => {
      if (current) updates = info;
    });
    return () => {
      current = false;
    };
  });

  let checking = $derived(updates === null);
  let latest = $derived(updates?.latest ?? null);
  let kind = $derived(updates?.kind ?? null);
  let runs = $derived(updates?.runs ?? []);
  let activeRun = $derived(runs.find((run) => run.status !== 'completed') ?? null);
  let hasUpdate = $derived(Boolean(latest && kind));

  // Suivi en direct tant qu'une mise à jour tourne.
  $effect(() => {
    if (!activeRun) return;
    const timer = setInterval(() => void refreshAll(), 15000);
    return () => clearInterval(timer);
  });

  function runLabel(run: { status: string; conclusion: string | null }): string {
    if (run.status !== 'completed') return runLabels[run.status]?.() ?? run.status;
    return runLabels[run.conclusion ?? '']?.() ?? m.upd_run_done();
  }

  function formatDate(iso: string): string {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? iso : dateFormat.format(date);
  }

  function policyText(): string {
    if (data.updateMode === 'manual') return m.upd_manual_mode();
    const why = data.monoSite ? m.extp_update_admin_only() : m.extp_update_shared();
    if (updates?.policy === 'automatic') {
      const auto = data.updateMode === 'self' ? m.upd_auto_self() : kind === 'patch' ? m.upd_auto_patch() : m.upd_auto_minor();
      return `${auto} ${data.canUpdate ? m.upd_install_now_too() : why}`;
    }
    const manual = kind === 'major' ? m.upd_major_text() : m.upd_manual_text();
    return data.canUpdate ? manual : `${manual} ${why}`;
  }
</script>

<svelte:head>
  <title>{m.nav_extensions()} — Lightframe</title>
</svelte:head>

<AppTopbar
  title={m.nav_extensions()}
  description={m.extp_description()}
  {siteId}
  siteSlug={data.siteSlug}
  monoSite={data.monoSite}
/>

<div class="extensions-page">
  {#if form && 'message' in form && form.message}
    <p class="notice is-error" role="alert"><CircleAlert size={16} /> {form.message}</p>
  {/if}
  {#if form && 'requested' in form && form.requested}
    <p class="notice is-success" role="status">{m.upd_requested({ version: form.requested })}</p>
  {/if}

  {#if updates?.latestError}
    <p class="notice is-error" role="alert"><CircleAlert size={16} /> {m.upd_check_failed({ error: updates.latestError })}</p>
  {:else if latest && kind}
    <section class="banner" aria-labelledby="update-title">
      <span class="banner-icon" aria-hidden="true"><Download size={20} /></span>
      <div class="banner-body">
        <p id="update-title" class="banner-title">
          {m.extp_banner({ version: latest.version })}
          <span class="kind">{kindLabels[kind]()}</span>
        </p>
        <p class="banner-text">{policyText()}</p>
        {#if updates?.latestNotes}
          <details class="notes" open>
            <summary>{m.extp_see_notes()}</summary>
            <p class="notes-title">{m.upd_notes_title({ version: latest.version })}</p>
            <ul class="notes-list">
              {#each updates.latestNotes.items as item (item.title)}
                <li><strong>{item.title}</strong> <span>{item.text}</span></li>
              {/each}
            </ul>
          </details>
        {:else if latest.notes}
          <details class="notes">
            <summary>{m.extp_see_notes()}</summary>
            <p class="notes-title">{m.upd_notes_title({ version: latest.version })}</p>
            <p class="notes-body">{latest.notes}</p>
          </details>
        {/if}
      </div>
      {#if data.canUpdate && data.updateMode !== 'manual'}
        <form
          method="POST"
          action="?/update"
          use:enhance={({ cancel }) => {
            // Hors flotte, l'instance remplace son propre code : l'administrateur confirme.
            if (data.updateMode === 'self' && !confirm(m.upd_confirm({ version: latest.version }))) {
              cancel();
              return;
            }
            updating = true;
            return async ({ update }) => {
              await update();
              updating = false;
            };
          }}
        >
          <button class="btn-primary" type="submit" disabled={updating || Boolean(activeRun)}>
            {#if updating || activeRun}
              <Loader2 size={16} class="spin" /> {m.upd_in_progress()}
            {:else}
              {m.upd_update_now()}
            {/if}
          </button>
        </form>
      {/if}
    </section>
  {/if}

  <p class="intro">{m.extp_intro()}</p>
  {#if !data.canManage}
    <p class="notice">{m.extp_owner_only()}</p>
  {/if}

  <div class="toolbar">
    <nav class="filters" aria-label={m.extp_filters_aria()}>
      {#each filters as entry (entry.id)}
        <button type="button" class="filter" class:current={filter === entry.id} aria-pressed={filter === entry.id} onclick={() => (filter = entry.id)}>
          {entry.label}
        </button>
      {/each}
    </nav>
    {#if data.canManage}
      <a class="add-link" href="{basePath}/extensions/add"><Plus size={16} /> {m.nav_add_extension()}</a>
    {/if}
  </div>

  <table class="table">
    <thead>
      <tr>
        <th scope="col">{m.extp_col_extension()}</th>
        <th scope="col">{m.extp_col_description()}</th>
        <th scope="col">{m.extp_col_auto()}</th>
      </tr>
    </thead>
    <tbody>
      <tr class="row core" class:has-update={hasUpdate}>
        <td>
          <div class="cell-name">
            <span class="row-icon" aria-hidden="true"><Box size={20} weight="duotone" /></span>
            <span class="name-block">
              <span class="name">Lightframe</span>
              <span class="meta">{m.extp_version({ version: data.installed })}</span>
              <button type="button" class="whats-new" aria-haspopup="dialog" onclick={() => ui.openWhatsNew()}>{m.wn_open()}</button>
            </span>
          </div>
        </td>
        <td class="cell-desc" data-label={m.extp_col_description()}>
          <p class="desc">{m.extp_core_tagline()}</p>
          {#if checking}
            <p class="meta" role="status"><Loader2 size={12} class="spin" /> {m.upd_checking()}</p>
          {:else if latest && !kind}
            <p class="meta is-ok">{m.upd_up_to_date()}</p>
          {/if}
          {#if data.updateMode === 'manual'}
            <p class="meta">{m.upd_not_in_fleet()}</p>
          {/if}
        </td>
        <td class="cell-auto" data-label={m.extp_col_auto()}>
          {#if data.canUpdate && data.updateMode !== 'manual'}
            <form
              method="POST"
              action="?/setAuto"
              use:enhance={() => {
                savingAuto = true;
                return async ({ update }) => {
                  await update({ reset: false });
                  savingAuto = false;
                };
              }}
            >
              {#if !data.autoUpdate}<input type="hidden" name="enabled" value="on" />{/if}
              <button class="toggle" class:on={data.autoUpdate} type="submit" role="switch" aria-checked={data.autoUpdate} disabled={savingAuto}>
                <span class="sr-only">{m.upd_auto_title()}</span>
                <span class="knob"></span>
              </button>
            </form>
          {/if}
          <span class="meta">{data.autoUpdate ? m.extp_auto_on() : m.extp_auto_off()}</span>
        </td>
      </tr>

      {#each visible as extension (extension.id)}
        {@const active = hasExtension(data.extensions, extension.id)}
        {@const Icon = icons[extension.id]}
        <tr class="row" class:inactive={!active}>
          <td>
            <div class="cell-name">
            <span class="row-icon" aria-hidden="true"><Icon size={20} weight="duotone" /></span>
            <span class="name-block">
              <span class="name">{extension.name}</span>
              {#if data.canManage && data.writable}
                <form
                  method="POST"
                  action="?/setExtension"
                  use:enhance={() => {
                    pendingId = extension.id;
                    return async ({ update }) => {
                      await update();
                      pendingId = null;
                    };
                  }}
                >
                  <input type="hidden" name="id" value={extension.id} />
                  <input type="hidden" name="enabled" value={active ? '0' : '1'} />
                  <button
                    class="row-action"
                    class:danger={active}
                    type="submit"
                    disabled={pendingId === extension.id}
                    aria-label={active ? m.extp_disable({ name: extension.name }) : m.extp_enable({ name: extension.name })}
                  >
                    {#if pendingId === extension.id}<Loader2 size={13} class="spin" />{/if}
                    {active ? m.extp_deactivate() : m.appr_activate()}
                  </button>
                </form>
              {:else}
                <span class="meta">{active ? m.extp_active() : m.extp_inactive()}</span>
              {/if}
            </span>
            </div>
          </td>
          <td class="cell-desc" data-label={m.extp_col_description()}>
            <p class="desc">{extension.description}</p>
            <p class="meta">{m.extp_version({ version: data.installed })} · {m.extp_built_in()}</p>
          </td>
          <td class="cell-auto" data-label={m.extp_col_auto()}>
            <span class="meta">{m.extp_with_core()}</span>
          </td>
        </tr>
      {:else}
        <tr class="row">
          <td class="cell-empty" colspan="3">{m.extp_filter_empty()}</td>
        </tr>
      {/each}
    </tbody>
  </table>

  {#if data.inFleet}
    <details class="rules">
      <summary>{m.extp_auto_rules()}</summary>
      <p>{m.upd_auto_text()}</p>
      <ul>
        <li><strong>{m.upd_rule_patch_label()}</strong> {m.upd_rule_patch()}</li>
        <li><strong>{m.upd_rule_minor_label()}</strong> {m.upd_rule_minor()}</li>
        <li><strong>{m.upd_rule_major_label()}</strong> {m.upd_rule_major()}</li>
        <li>{m.upd_rule_rollback()}</li>
      </ul>
    </details>
  {:else if data.updateMode === 'self'}
    <details class="rules">
      <summary>{m.extp_auto_rules()}</summary>
      <ul>
        <li>{m.upd_self_rule_on()}</li>
        <li>{m.upd_self_rule_off()}</li>
        <li><strong>{m.upd_rule_major_label()}</strong> {m.upd_rule_major()}</li>
        <li>{m.upd_self_rule_check()}</li>
      </ul>
    </details>
  {/if}

  {#if runs.length > 0}
    <section class="history">
      <h2 class="history-title">{m.upd_history()}</h2>
      <ul class="runs">
        {#each runs as run (run.id)}
          <li class="run">
            <span class="run-date">{formatDate(run.createdAt)}</span>
            <span class="run-state" class:is-ok={run.conclusion === 'success'} class:is-ko={run.conclusion === 'failure'}>
              {runLabel(run)}
            </span>
            {#if run.detail}<span class="meta">{run.detail}</span>{/if}
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</div>

<style>
  .extensions-page {
    padding: 24px;
    max-width: 1080px;
  }

  .intro {
    margin: 0 0 16px;
    max-width: 72ch;
    font-size: 14px;
    line-height: 1.6;
    color: var(--color-text-secondary);
  }

  .notice {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    margin: 0 0 16px;
    padding: 12px 16px;
    border-radius: var(--radius-xl);
    background: var(--color-bg-tertiary);
    font-size: 14px;
    line-height: 1.55;
    color: var(--color-text-secondary);
  }

  .notice.is-error {
    background: var(--color-error-bg);
    color: var(--color-error);
  }

  .notice.is-success {
    background: var(--color-success-bg);
    color: var(--color-success);
  }

  .banner {
    display: flex;
    align-items: flex-start;
    gap: 14px;
    margin: 0 0 20px;
    padding: 18px 20px;
    border: 1px solid var(--color-warning);
    border-left-width: 4px;
    border-radius: var(--radius-xl);
    background: var(--color-warning-bg);
  }

  .banner-icon {
    display: flex;
    margin-top: 2px;
    color: var(--color-warning);
  }

  .banner-body {
    flex: 1;
    min-width: 0;
  }

  .banner-title {
    margin: 0;
    font-size: 15px;
    font-weight: 650;
    color: var(--color-text-primary);
  }

  .kind {
    margin-left: 8px;
    padding: 2px 8px;
    border-radius: var(--radius-full);
    background: var(--color-bg-primary);
    font-size: 12px;
    font-weight: 600;
    color: var(--color-text-secondary);
  }

  .banner-text {
    margin: 6px 0 0;
    max-width: 70ch;
    font-size: 14px;
    line-height: 1.6;
    color: var(--color-text-secondary);
  }

  .notes {
    margin-top: 10px;
    font-size: 14px;
  }

  .notes summary,
  .rules summary {
    cursor: pointer;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .notes-title {
    margin: 10px 0 4px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .notes-body {
    margin: 0;
    line-height: 1.7;
    color: var(--color-text-secondary);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .notes-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
    line-height: 1.6;
    color: var(--color-text-secondary);
  }

  .notes-list strong {
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .whats-new {
    align-self: flex-start;
    min-height: 32px;
    padding: 0;
    border: none;
    background: none;
    font: inherit;
    font-size: 13px;
    color: var(--color-text-primary);
    text-decoration: underline;
    text-underline-offset: 2px;
    cursor: pointer;
  }

  .btn-primary {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
    padding: 10px 18px;
    border: none;
    border-radius: var(--radius-md);
    background: var(--color-primary);
    color: var(--color-on-primary);
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
  }

  .btn-primary:disabled {
    opacity: 0.6;
    cursor: progress;
  }

  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin: 0 0 12px;
  }

  .filters {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }

  .add-link {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 8px 14px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-bg-primary);
    font-size: 14px;
    font-weight: 600;
    color: var(--color-text-primary);
    text-decoration: none;
  }

  .add-link:hover {
    border-color: var(--color-text-muted);
  }

  .filter {
    padding: 6px 12px;
    border: none;
    border-radius: var(--radius-full);
    background: transparent;
    font-size: 13px;
    font-weight: 600;
    color: var(--color-text-secondary);
    cursor: pointer;
  }

  .filter:hover {
    color: var(--color-text-primary);
  }

  .filter.current {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .table {
    width: 100%;
    border-collapse: separate;
    border-spacing: 0;
    overflow: hidden;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-xl);
    background: var(--color-bg-primary);
    font-size: 14px;
  }

  th {
    padding: 12px 16px;
    border-bottom: 1px solid var(--color-border);
    background: var(--color-bg-secondary);
    text-align: left;
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--color-text-muted);
  }

  td {
    padding: 16px;
    border-bottom: 1px solid var(--color-border);
    vertical-align: top;
  }

  tbody tr:last-child td {
    border-bottom: none;
  }

  .row.core {
    background: var(--color-bg-secondary);
  }

  .row.core.has-update td:first-child {
    box-shadow: inset 4px 0 0 var(--color-warning);
  }

  .row.inactive .name,
  .row.inactive .desc {
    color: var(--color-text-muted);
  }

  .cell-name {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    min-width: 220px;
  }

  .row-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    width: 36px;
    height: 36px;
    border-radius: var(--radius-md);
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .name-block {
    display: grid;
    gap: 4px;
    justify-items: start;
  }

  .name {
    font-weight: 650;
    color: var(--color-text-primary);
  }

  .desc {
    margin: 0;
    line-height: 1.55;
    color: var(--color-text-secondary);
  }

  .meta {
    margin: 4px 0 0;
    font-size: 12.5px;
    color: var(--color-text-muted);
  }

  .meta.is-ok {
    color: var(--color-success);
    font-weight: 600;
  }

  .row-action {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0;
    border: none;
    background: none;
    font-size: 13px;
    font-weight: 600;
    color: var(--color-primary);
    cursor: pointer;
  }

  .row-action.danger {
    color: var(--color-error);
  }

  .row-action:hover:not(:disabled) {
    text-decoration: underline;
  }

  .row-action:disabled {
    opacity: 0.6;
    cursor: progress;
  }

  .cell-auto {
    width: 200px;
  }

  .cell-auto form {
    display: inline-flex;
    vertical-align: middle;
    margin-right: 8px;
  }

  .cell-empty {
    text-align: center;
    color: var(--color-text-muted);
  }

  .toggle {
    position: relative;
    width: 40px;
    height: 22px;
    padding: 0;
    border: 1px solid var(--color-border);
    border-radius: 999px;
    background: var(--color-bg-tertiary);
    cursor: pointer;
    transition: all 200ms ease-out;
  }

  .toggle.on {
    border-color: var(--color-primary);
    background: var(--color-primary);
  }

  .toggle:disabled {
    opacity: 0.6;
    cursor: progress;
  }

  .knob {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 16px;
    height: 16px;
    border-radius: 999px;
    background: #fff;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
    transition: transform 200ms ease-out;
  }

  .toggle.on .knob {
    transform: translateX(18px);
  }

  .toggle:focus-visible {
    outline: 2px solid var(--color-border-focus);
    outline-offset: 2px;
  }

  .rules {
    margin: 16px 0 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--color-text-secondary);
  }

  .rules p {
    margin: 10px 0 6px;
    max-width: 72ch;
  }

  .rules ul {
    display: grid;
    gap: 4px;
    margin: 0;
    padding-left: 20px;
  }

  .history {
    margin-top: 28px;
  }

  .history-title {
    margin: 0 0 10px;
    font-size: 15px;
    font-weight: 650;
    color: var(--color-text-primary);
  }

  .runs {
    display: grid;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .run {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 8px;
    padding: 10px 14px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    font-size: 14px;
  }

  .run-date {
    color: var(--color-text-secondary);
  }

  .run-state {
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .run-state.is-ok {
    color: var(--color-success);
  }

  .run-state.is-ko {
    color: var(--color-error);
  }

  :global(.spin) {
    animation: spin 1s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }

  @media (max-width: 768px) {
    .extensions-page {
      padding: 12px;
    }

    .banner {
      flex-wrap: wrap;
    }

    .banner-body {
      flex-basis: calc(100% - 34px);
    }

    .banner form {
      margin-left: 34px;
    }

    thead {
      display: none;
    }

    .table,
    tbody,
    tr,
    td {
      display: block;
      width: 100%;
    }

    td {
      padding: 10px 16px;
      border-bottom: none;
    }

    td[data-label]::before {
      content: attr(data-label);
      display: block;
      margin-bottom: 4px;
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--color-text-muted);
    }

    tbody tr {
      padding: 6px 0;
      border-bottom: 1px solid var(--color-border);
    }

    tbody tr:last-child {
      border-bottom: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .toggle,
    .knob {
      transition: none;
    }
  }
</style>
