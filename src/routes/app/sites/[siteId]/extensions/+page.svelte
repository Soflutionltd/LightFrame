<!--
  LIGHTFRAME — Extensions du site, façon WordPress.
  En tête : Lightframe (version, bandeau de mise à jour, réglage automatique).
  Dessous : les extensions, à activer ou désactiver, et les écrans reliés dans la même liste ; le nom d'une
  extension active ou d'un écran relié ouvre son écran, un interrupteur choisit sa présence dans la barre
  latérale (propriétaire). Puis l'ajout d'un écran relié (propriétaire) et l'historique des mises à jour.
-->
<script lang="ts">
  import { page } from '$app/state';
  import { enhance } from '$app/forms';
  import { refreshAll } from '$app/navigation';
  import { AppTopbar } from '#lib/components/app/index.js';
  import { Box, CircleAlert, Download, ExternalLink, KeyRound, Loader2, Plus, Puzzle, Trash2, X } from '#lib/components/icons.js';
  import { hasExtension, type ExtensionId } from '#lib/extensions/index.js';
  import { extensionHome, extensionIcon } from '#lib/extensions/admin.js';
  import { isLinkedScreenInSidebar } from '#lib/extensions/sidebar.js';
  import {
    activeLinkedScreens,
    LINKED_SCREEN_LABEL_MAX,
    LINKED_SCREEN_PATH_MAX,
    LINKED_SCREENS_MAX,
    linkedScreenSlug,
    trashedLinkedScreens,
    type LinkedScreen
  } from '#lib/extensions/linked-screens.js';
  import {
    evaluateBuiltInHealth,
    evaluateCoreHealth,
    evaluateSatelliteHealth,
    type ExtensionHealth,
    type HealthReason,
    type SatelliteProbeResult
  } from '#lib/extensions/health.js';
  import { getLocale } from '#lib/i18n.js';
  import { m } from '#lib/paraglide/messages.js';
  import { ui } from '#lib/stores/ui.svelte.js';
  import { cloudflareTokenTemplateUrl } from '#lib/utils/cloudflare-token-url.js';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let siteId = $derived(page.params.siteId ?? '');
  let basePath = $derived(data.monoSite ? '/admin' : `/app/sites/${siteId}`);
  let pendingId = $state<ExtensionId | null>(null);
  let updating = $state(false);
  let savingAuto = $state(false);
  let tokenPanelOpen = $state(false);
  let tokenPending = $state(false);
  let tokenRemoving = $state(false);
  let activeTab = $state<'all' | 'active' | 'inactive'>('all');
  /** Écran relié en cours d'enregistrement : son chemin, ou `add` pour le formulaire d'ajout. */
  let linkedPending = $state<string | null>(null);
  let satellitePending = $state(false);
  /** Réglage de barre latérale en cours d'enregistrement : `ext:<id>` ou `screen:<chemin>`. */
  let sidebarPending = $state<string | null>(null);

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

  // Seules les extensions actives et les écrans reliés actifs s'affichent dans Actives ;
  // les éléments retirés vont dans l'onglet Supprimées où ils restent restaurables en un clic.
  let activeExtensions = $derived(
    data.catalog.filter((extension) => hasExtension(data.extensions, extension.id))
  );
  let trashedExtensionsList = $derived(
    data.catalog.filter((extension) => data.trashedExtensions.includes(extension.id) && !hasExtension(data.extensions, extension.id))
  );
  let activeLinked = $derived(activeLinkedScreens(data.linkedScreens));
  let trashedLinked = $derived(trashedLinkedScreens(data.linkedScreens));
  let activeCount = $derived(activeExtensions.length + activeLinked.length);
  let inactiveCount = $derived(trashedExtensionsList.length + trashedLinked.length);
  let allCount = $derived(activeCount + inactiveCount);
  let showActiveRows = $derived(activeTab === 'all' || activeTab === 'active');
  let showInactiveRows = $derived(activeTab === 'all' || activeTab === 'inactive');
  let visibleCount = $derived(
    (showActiveRows ? activeCount : 0) + (showInactiveRows ? inactiveCount : 0)
  );

  function catalogName(id: string): string {
    return data.catalog.find((extension) => extension.id === id)?.name ?? id;
  }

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

  // Sondage asynchrone des manifestes satellites pour le calcul de santé et de version.
  let satelliteProbes = $state<Record<string, SatelliteProbeResult> | null>(null);
  $effect(() => {
    const pending = data.satelliteProbes;
    let current = true;
    void pending.then((probes) => {
      if (current) satelliteProbes = probes;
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
  let lastRunFailed = $derived(runs[0]?.status === 'completed' && runs[0]?.conclusion === 'failure');

  let coreHealth = $derived<ExtensionHealth | null>(
    updates === null
      ? null
      : evaluateCoreHealth({
          installedVersion: data.installed,
          latestVersion: latest?.version ?? null,
          autoUpdate: data.updateMode !== 'manual' && data.autoUpdate,
          lastRunFailed
        })
  );

  function builtInInstalledAt(id: ExtensionId): string | null {
    return data.extensionMetadata?.[id]?.installedAt ?? data.installedAt ?? null;
  }

  function builtInHealth(extension: { id: string; version: string; updatedAt: string }): ExtensionHealth | null {
    if (!coreHealth) return null;
    return evaluateBuiltInHealth({
      coreHealth,
      extensionId: extension.id,
      version: extension.version,
      updatedAt: extension.updatedAt,
      centralAdvisories: data.centralAdvisories
    });
  }

  function satelliteVersion(screen: LinkedScreen): string | null {
    if (screen.version) return screen.version;
    const probe = satelliteProbes?.[screen.path];
    if (probe?.status === 'ok') return probe.manifest.version;
    return null;
  }

  function satelliteDescription(screen: LinkedScreen): string | null {
    if (screen.description) return screen.description;
    const probe = satelliteProbes?.[screen.path];
    if (probe?.status === 'ok') return probe.manifest.description;
    return null;
  }

  function publishDirectoryHref(screen: LinkedScreen, slug: string): string | null {
    if (!data.directoryUrl) return null;
    const base = `${data.directoryUrl.replace(/\/$/, '')}/submit`;
    const params = new URLSearchParams();
    params.set('slug', screen.extensionId ?? slug);
    params.set('name', screen.label);
    const desc = satelliteDescription(screen);
    if (desc) params.set('description', desc);
    if (screen.author) params.set('author', screen.author);
    const mount = (screen.manifestPath ?? screen.path).replace(/\/+$/, '');
    if (data.siteOrigin.startsWith('https://')) {
      params.set('manifestUrl', `${data.siteOrigin}${mount}/.well-known/lightframe-extension.json`);
      params.set('websiteUrl', data.siteOrigin);
    }
    return `${base}?${params.toString()}`;
  }

  function satelliteHealth(screen: LinkedScreen): ExtensionHealth | null {
    if (satelliteProbes === null) return null;
    const probe = satelliteProbes[screen.path] ?? { status: 'missing' };
    return evaluateSatelliteHealth({
      coreVersion: data.installed,
      extensionId: screen.extensionId,
      storedVersion: screen.version,
      storedInstalledAt: screen.installedAt,
      storedUpdatedAt: screen.updatedAt,
      storedMinCoreVersion: screen.minCoreVersion,
      approvedPermissions: screen.approvedPermissions,
      approvedRoutes: screen.publicRoutes,
      approvedAiToolsEndpoints: [
        ...(screen.aiToolsEndpoint ? [screen.aiToolsEndpoint] : []),
        ...(screen.sections ?? [])
          .map((section) => section.aiToolsEndpoint)
          .filter((ep): ep is string => Boolean(ep))
      ],
      centralAdvisories: data.centralAdvisories,
      probe
    });
  }

  function healthLevelLabel(level: ExtensionHealth['level']): string {
    if (level === 'healthy') return m.extp_health_healthy();
    if (level === 'warning') return m.extp_health_warning();
    return m.extp_health_critical();
  }

  function healthReasonText(reason: HealthReason): string {
    switch (reason.code) {
      case 'up_to_date':
        return m.extp_health_up_to_date();
      case 'update_patch':
        return m.extp_health_update_patch({ version: reason.detail ?? '' });
      case 'update_minor':
        return m.extp_health_update_minor({ version: reason.detail ?? '' });
      case 'update_major':
        return m.extp_health_update_major({ version: reason.detail ?? '' });
      case 'last_update_failed':
        return m.extp_health_last_update_failed();
      case 'auto_update_off':
        return m.extp_health_auto_update_off();
      case 'version_missing':
        return m.extp_health_version_missing();
      case 'manifest_missing':
        return m.extp_health_manifest_missing();
      case 'manifest_unreachable':
        return reason.detail
          ? m.extp_health_manifest_unreachable_status({ status: reason.detail })
          : m.extp_health_manifest_unreachable();
      case 'incompatible_core':
        return m.extp_health_incompatible_core({ version: reason.detail ?? '' });
      case 'deprecated':
        return m.extp_health_deprecated();
      case 'security_advisory':
        return m.extp_health_security_advisory({ count: reason.detail ?? '1' });
      case 'central_advisory':
        return m.extp_health_central_advisory({ count: reason.detail ?? '1' });
      case 'privilege_escalation':
        return m.extp_health_privilege_escalation({ detail: reason.detail ?? '' });
      case 'signature_missing':
        return m.extp_health_signature_missing();
      case 'signature_invalid':
        return m.extp_health_signature_invalid();
      case 'date_missing':
        return m.extp_health_date_missing();
      case 'future_date':
        return m.extp_health_future_date();
      case 'stale_6m':
        return m.extp_health_stale_6m();
      case 'stale_12m':
        return m.extp_health_stale_12m();
      case 'stale_24m':
        return m.extp_health_stale_24m();
    }
  }

  // Ouvre automatiquement le panneau en cas d'erreur sur le formulaire du jeton.
  $effect(() => {
    if (form && 'tokenError' in form && form.tokenError) {
      tokenPanelOpen = true;
    } else if (form && (('tokenSaved' in form && form.tokenSaved) || ('tokenRemoved' in form && form.tokenRemoved))) {
      tokenPanelOpen = false;
    }
  });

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
  {#if form && 'tokenSaved' in form && form.tokenSaved}
    <p class="notice is-success" role="status">{m.extp_token_saved()}</p>
  {/if}
  {#if form && 'tokenRemoved' in form && form.tokenRemoved}
    <p class="notice" role="status">{m.extp_token_removed()}</p>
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
      {:else if data.canUpdate && data.updateMode === 'manual'}
        <button
          class="btn-primary"
          type="button"
          aria-haspopup="dialog"
          disabled={Boolean(activeRun)}
          onclick={() => ui.openManualUpdate()}
        >
          {#if activeRun}
            <Loader2 size={16} class="spin" /> {m.upd_in_progress()}
          {:else}
            {m.upd_manual_btn()}
          {/if}
        </button>
      {/if}
    </section>
  {/if}

  <p class="intro">{m.extp_intro()}</p>
  {#if !data.canManage}
    <p class="notice">{m.extp_owner_only()}</p>
  {/if}

  <div class="toolbar">
    <div class="filter-tabs" role="tablist" aria-label={m.extp_filters_aria()}>
      <button
        type="button"
        role="tab"
        class="filter-tab"
        class:is-active={activeTab === 'all'}
        aria-selected={activeTab === 'all'}
        onclick={() => (activeTab = 'all')}
      >
        {m.extp_filter_all({ count: allCount })}
      </button>
      <button
        type="button"
        role="tab"
        class="filter-tab"
        class:is-active={activeTab === 'active'}
        aria-selected={activeTab === 'active'}
        onclick={() => (activeTab = 'active')}
      >
        {m.extp_filter_active({ count: activeCount })}
      </button>
      <button
        type="button"
        role="tab"
        class="filter-tab"
        class:is-active={activeTab === 'inactive'}
        aria-selected={activeTab === 'inactive'}
        onclick={() => (activeTab = 'inactive')}
      >
        {m.extp_filter_inactive({ count: inactiveCount })}
      </button>
    </div>
    {#if data.canManage}
      <a class="add-link" href="{basePath}/extensions/add"><Plus size={16} /> {m.nav_add_extension()}</a>
    {/if}
  </div>

  {#if form && 'linkedListError' in form && form.linkedListError}
    <p class="notice is-error" role="alert"><CircleAlert size={16} /> {form.linkedListError}</p>
  {/if}
  {#if form && 'movedToTrash' in form && form.movedToTrash}
    <p class="notice" role="status">{m.extp_moved_to_trash({ name: form.movedToTrash })}</p>
  {:else if form && 'movedToTrashId' in form && form.movedToTrashId}
    <p class="notice" role="status">{m.extp_moved_to_trash({ name: catalogName(form.movedToTrashId) })}</p>
  {:else if form && 'restored' in form && form.restored}
    <p class="notice is-success" role="status">{m.extp_restored({ name: form.restored })}</p>
  {:else if form && 'restoredId' in form && form.restoredId}
    <p class="notice is-success" role="status">{m.extp_restored({ name: catalogName(form.restoredId) })}</p>
  {:else if form && 'deletedForever' in form && form.deletedForever}
    <p class="notice" role="status">{m.extp_deleted_forever({ name: form.deletedForever })}</p>
  {:else if form && 'deletedForeverId' in form && form.deletedForeverId}
    <p class="notice" role="status">{m.extp_deleted_forever({ name: catalogName(form.deletedForeverId) })}</p>
  {/if}

  {#snippet healthMeter(name: string, health: ExtensionHealth | null)}
    {#if health === null}
      <p class="meta health-loading" role="status">
        <Loader2 size={12} class="spin" /> {m.extp_health_checking()}
      </p>
    {:else}
      {@const visibleReasons = health.reasons.slice(0, 2)}
      {@const allReasonsTitle = health.reasons.map((item) => healthReasonText(item)).join(' · ')}
      <div class="health-box" title={allReasonsTitle}>
        <div class="health-head">
          <span class="health-score is-{health.level}">{health.score} %</span>
          <span class="health-badge is-{health.level}">{healthLevelLabel(health.level)}</span>
        </div>
        <div
          class="health-track"
          role="meter"
          aria-label={m.extp_health_aria({ name, score: String(health.score) })}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={health.score}
        >
          <span class="health-fill is-{health.level}" style="width: {health.score}%"></span>
        </div>
        <ul class="health-reasons">
          {#each visibleReasons as reason (reason.code)}
            <li class:is-warn={reason.penalty > 0 && health.level === 'warning'} class:is-crit={reason.penalty >= 35 || health.level === 'critical'}>
              {healthReasonText(reason)}
            </li>
          {/each}
        </ul>
      </div>
    {/if}
  {/snippet}

  <table class="table">
    <thead>
      <tr>
        <th scope="col">{m.extp_col_extension()}</th>
        <th scope="col">{m.extp_col_description()}</th>
        <th scope="col">{m.extp_col_health()}</th>
        <th scope="col">{m.extp_col_auto()}</th>
        <th scope="col">{m.extp_col_sidebar()}</th>
      </tr>
    </thead>
    <tbody>
      {#if showActiveRows}
      <tr class="row core" class:has-update={hasUpdate}>
        <td>
          <div class="cell-name">
            <span class="row-icon" aria-hidden="true"><Box size={20} weight="duotone" /></span>
            <span class="name-block">
              <span class="name">Lightframe</span>
              <span class="meta">{m.extp_version({ version: data.installed })}</span>
              {#if data.installedAt}
                <span class="meta">{m.wn_installed_on({ date: formatDate(data.installedAt) })}</span>
              {/if}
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
          {#if data.selfUpdateConfig?.source === 'stored'}
            <button
              type="button"
              class="token-link"
              aria-expanded={tokenPanelOpen}
              onclick={() => (tokenPanelOpen = !tokenPanelOpen)}
            >
              <KeyRound size={12} /> {m.extp_token_manage()}
            </button>
          {/if}
        </td>
        <td class="cell-health" data-label={m.extp_col_health()}>
          {@render healthMeter('Lightframe', coreHealth)}
        </td>
        <td class="cell-auto" data-label={m.extp_col_auto()}>
          <div class="auto-control">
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
            {:else if data.selfUpdateConfig}
              <button
                class="toggle"
                type="button"
                role="switch"
                aria-checked="false"
                aria-expanded={tokenPanelOpen}
                onclick={() => (tokenPanelOpen = !tokenPanelOpen)}
              >
                <span class="sr-only">{m.upd_auto_title()}</span>
                <span class="knob"></span>
              </button>
            {/if}
            <span class="meta">
              {#if data.updateMode !== 'manual' && data.autoUpdate}
                {m.extp_auto_on()}
              {:else}
                {m.extp_auto_off()}
              {/if}
            </span>
            {#if data.updateMode === 'manual' && data.selfUpdateConfig}
              <button
                type="button"
                class="token-link"
                aria-expanded={tokenPanelOpen}
                onclick={() => (tokenPanelOpen = !tokenPanelOpen)}
              >
                {m.extp_token_configure()}
              </button>
            {/if}
          </div>
        </td>
        <td class="cell-blank"></td>
      </tr>

      {#each activeExtensions as extension (extension.id)}
        {@const Icon = extensionIcon(extension.id)}
        {@const inSidebar = !data.sidebarHiddenExtensions.includes(extension.id)}
        {@const extInstalledDate = builtInInstalledAt(extension.id)}
        <tr class="row is-active-ext">
          <td>
            <div class="cell-name">
              <span class="row-icon" aria-hidden="true"><Icon size={20} weight="duotone" /></span>
              <span class="name-block">
                <a class="name" href="{basePath}{extensionHome(extension.id)}">{extension.name}</a>
                <span class="meta">{m.extp_version({ version: extension.version })}</span>
                {#if extInstalledDate}
                  <span class="meta">{m.wn_installed_on({ date: formatDate(extInstalledDate) })}</span>
                {/if}
                <div class="row-actions">
                  <a
                    class="row-action"
                    href="{basePath}{extensionHome(extension.id)}"
                    aria-label={m.extp_open_aria({ name: extension.name })}
                  >
                    {m.extp_open()}
                  </a>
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
                      <input type="hidden" name="enabled" value="0" />
                      <button
                        class="row-action"
                        type="submit"
                        disabled={pendingId === extension.id}
                        aria-label={m.extp_disable({ name: extension.name })}
                      >
                        {#if pendingId === extension.id}<Loader2 size={13} class="spin" />{/if}
                        {m.extp_deactivate()}
                      </button>
                    </form>
                    <form
                      method="POST"
                      action="?/deleteExtensionFromTrash"
                      use:enhance={({ cancel }) => {
                        if (!confirm(m.extp_delete_forever_builtin_confirm({ name: extension.name }))) {
                          cancel();
                          return;
                        }
                        pendingId = extension.id;
                        return async ({ update }) => {
                          await update();
                          pendingId = null;
                        };
                      }}
                    >
                      <input type="hidden" name="id" value={extension.id} />
                      <button
                        class="row-action danger"
                        type="submit"
                        disabled={pendingId === extension.id}
                        aria-label={m.extp_delete_forever_aria({ name: extension.name })}
                      >
                        {m.common_delete()}
                      </button>
                    </form>
                  {/if}
                </div>
              </span>
            </div>
          </td>
          <td class="cell-desc" data-label={m.extp_col_description()}>
            <p class="desc">{extension.description}</p>
            <p class="meta">{m.extp_built_in()}</p>
          </td>
          <td class="cell-health" data-label={m.extp_col_health()}>
            {@render healthMeter(extension.name, builtInHealth(extension))}
          </td>
          <td class="cell-auto" data-label={m.extp_col_auto()}>
            <span class="meta">{m.extp_with_core()}</span>
          </td>
          <td class="cell-sidebar" data-label={m.extp_col_sidebar()}>
            {#if data.canManage && data.writable}
              <form
                method="POST"
                action="?/setExtensionSidebar"
                use:enhance={() => {
                  sidebarPending = `ext:${extension.id}`;
                  return async ({ update }) => {
                    await update({ reset: false });
                    sidebarPending = null;
                  };
                }}
              >
                <input type="hidden" name="id" value={extension.id} />
                <input type="hidden" name="shown" value={inSidebar ? '0' : '1'} />
                <button
                  class="toggle"
                  class:on={inSidebar}
                  type="submit"
                  role="switch"
                  aria-checked={inSidebar}
                  disabled={sidebarPending === `ext:${extension.id}`}
                >
                  <span class="sr-only">{m.extp_sidebar_toggle({ name: extension.name })}</span>
                  <span class="knob"></span>
                </button>
              </form>
            {/if}
            <span class="meta">{inSidebar ? m.extp_sidebar_on() : m.extp_sidebar_off()}</span>
          </td>
        </tr>
      {/each}

      {#each activeLinked as screen (screen.path)}
        {@const inSidebar = isLinkedScreenInSidebar(screen)}
        {@const screenSlug = linkedScreenSlug(screen, activeLinked)}
        {@const resolvedVersion = satelliteVersion(screen)}
        {@const resolvedDesc = satelliteDescription(screen)}
        <tr class="row is-active-ext">
          <td>
            <div class="cell-name">
              <span class="row-icon" aria-hidden="true"><Puzzle size={20} weight="duotone" /></span>
              <span class="name-block">
                <!-- Ouvert dans la coque LightFrame (sidebar + barre IA flottante unifiées). -->
                <a class="name" href="{basePath}/extension/{screenSlug}">{screen.label}</a>
                {#if resolvedVersion}
                  <span class="meta">{m.extp_version({ version: resolvedVersion })}</span>
                {:else}
                  <span class="meta is-warn">{m.extp_version_missing()}</span>
                {/if}
                {#if screen.installedAt}
                  <span class="meta">{m.wn_installed_on({ date: formatDate(screen.installedAt) })}</span>
                {:else}
                  <span class="meta">{m.extp_installed_unknown()}</span>
                {/if}
                <div class="row-actions">
                  <a
                    class="row-action"
                    href="{basePath}/extension/{screenSlug}"
                    aria-label={m.extp_open_aria({ name: screen.label })}
                  >
                    {m.extp_open()}
                  </a>
                  {#if data.canManage && data.writable}
                    <form
                      method="POST"
                      action="?/removeLinkedScreen"
                      use:enhance={() => {
                        linkedPending = screen.path;
                        return async ({ update }) => {
                          await update();
                          linkedPending = null;
                        };
                      }}
                    >
                      <input type="hidden" name="path" value={screen.path} />
                      <button
                        class="row-action"
                        type="submit"
                        disabled={linkedPending !== null}
                        aria-label={m.extp_disable({ name: screen.label })}
                      >
                        {#if linkedPending === screen.path}<Loader2 size={13} class="spin" />{/if}
                        {m.extp_deactivate()}
                      </button>
                    </form>
                    <form
                      method="POST"
                      action="?/deleteLinkedScreenPermanently"
                      use:enhance={({ cancel }) => {
                        if (!confirm(m.extp_delete_forever_confirm({ name: screen.label }))) {
                          cancel();
                          return;
                        }
                        linkedPending = screen.path;
                        return async ({ update }) => {
                          await update();
                          linkedPending = null;
                        };
                      }}
                    >
                      <input type="hidden" name="path" value={screen.path} />
                      <button
                        class="row-action danger"
                        type="submit"
                        disabled={linkedPending !== null}
                        aria-label={m.extp_delete_forever_aria({ name: screen.label })}
                      >
                        {m.common_delete()}
                      </button>
                    </form>
                    {@const submitHref = publishDirectoryHref(screen, screenSlug)}
                    {#if submitHref}
                      <a
                        class="row-action"
                        href={submitHref}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {m.extp_publish_directory()}
                      </a>
                    {/if}
                  {/if}
                </div>
              </span>
            </div>
          </td>
          <td class="cell-desc" data-label={m.extp_col_description()}>
            {#if resolvedDesc}
              <p class="desc">{resolvedDesc}</p>
            {/if}
            <p class="desc"><code class="linked-path">{screen.path}</code></p>
            <p class="meta">{m.extp_linked_kind()}</p>
          </td>
          <td class="cell-health" data-label={m.extp_col_health()}>
            {@render healthMeter(screen.label, satelliteHealth(screen))}
          </td>
          <td class="cell-blank"></td>
          <td class="cell-sidebar" data-label={m.extp_col_sidebar()}>
            {#if data.canManage && data.writable}
              <form
                method="POST"
                action="?/setLinkedScreenSidebar"
                use:enhance={() => {
                  sidebarPending = `screen:${screen.path}`;
                  return async ({ update }) => {
                    await update({ reset: false });
                    sidebarPending = null;
                  };
                }}
              >
                <input type="hidden" name="path" value={screen.path} />
                <input type="hidden" name="shown" value={inSidebar ? '0' : '1'} />
                <button
                  class="toggle"
                  class:on={inSidebar}
                  type="submit"
                  role="switch"
                  aria-checked={inSidebar}
                  disabled={sidebarPending === `screen:${screen.path}`}
                >
                  <span class="sr-only">{m.extp_sidebar_toggle({ name: screen.label })}</span>
                  <span class="knob"></span>
                </button>
              </form>
            {/if}
            <span class="meta">{inSidebar ? m.extp_sidebar_on() : m.extp_sidebar_off()}</span>
          </td>
        </tr>
      {/each}
      {/if}

      {#if showInactiveRows}
      {#each trashedExtensionsList as extension (extension.id)}
        {@const Icon = extensionIcon(extension.id)}
        {@const extInstalledDate = builtInInstalledAt(extension.id)}
        <tr class="row is-inactive-ext">
          <td>
            <div class="cell-name">
              <span class="row-icon" aria-hidden="true"><Icon size={20} weight="duotone" /></span>
              <span class="name-block">
                <span class="name">{extension.name}</span>
                <span class="meta">{m.extp_version({ version: extension.version })}</span>
                {#if extInstalledDate}
                  <span class="meta">{m.wn_installed_on({ date: formatDate(extInstalledDate) })}</span>
                {/if}
                {#if data.canManage && data.writable}
                  <div class="row-actions">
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
                      <input type="hidden" name="enabled" value="1" />
                      <button
                        class="row-action"
                        type="submit"
                        disabled={pendingId === extension.id}
                        aria-label={m.extp_enable({ name: extension.name })}
                      >
                        {#if pendingId === extension.id}<Loader2 size={13} class="spin" />{/if}
                        {m.extp_activate()}
                      </button>
                    </form>
                    <form
                      method="POST"
                      action="?/deleteExtensionFromTrash"
                      use:enhance={({ cancel }) => {
                        if (!confirm(m.extp_delete_forever_builtin_confirm({ name: extension.name }))) {
                          cancel();
                          return;
                        }
                        pendingId = extension.id;
                        return async ({ update }) => {
                          await update();
                          pendingId = null;
                        };
                      }}
                    >
                      <input type="hidden" name="id" value={extension.id} />
                      <button
                        class="row-action danger"
                        type="submit"
                        disabled={pendingId === extension.id}
                        aria-label={m.extp_delete_forever_aria({ name: extension.name })}
                      >
                        {m.common_delete()}
                      </button>
                    </form>
                  </div>
                {/if}
              </span>
            </div>
          </td>
          <td class="cell-desc" data-label={m.extp_col_description()}>
            <p class="desc">{extension.description}</p>
            <p class="meta">{m.extp_built_in()}</p>
          </td>
          <td class="cell-health" data-label={m.extp_col_health()}>
            {@render healthMeter(extension.name, builtInHealth(extension))}
          </td>
          <td class="cell-auto" data-label={m.extp_col_auto()}>
            <span class="meta">{m.extp_with_core()}</span>
          </td>
          <td class="cell-sidebar" data-label={m.extp_col_sidebar()}>
            <span class="meta">{m.extp_inactive()}</span>
          </td>
        </tr>
      {/each}

      {#each trashedLinked as screen (screen.path)}
        {@const resolvedVersion = satelliteVersion(screen)}
        {@const resolvedDesc = satelliteDescription(screen)}
        <tr class="row is-inactive-ext">
          <td>
            <div class="cell-name">
              <span class="row-icon" aria-hidden="true"><Puzzle size={20} weight="duotone" /></span>
              <span class="name-block">
                <span class="name">{screen.label}</span>
                {#if resolvedVersion}
                  <span class="meta">{m.extp_version({ version: resolvedVersion })}</span>
                {:else}
                  <span class="meta is-warn">{m.extp_version_missing()}</span>
                {/if}
                {#if screen.installedAt}
                  <span class="meta">{m.wn_installed_on({ date: formatDate(screen.installedAt) })}</span>
                {:else}
                  <span class="meta">{m.extp_installed_unknown()}</span>
                {/if}
                {#if data.canManage && data.writable}
                  <div class="row-actions">
                    <form
                      method="POST"
                      action="?/restoreLinkedScreen"
                      use:enhance={() => {
                        linkedPending = screen.path;
                        return async ({ update }) => {
                          await update();
                          linkedPending = null;
                        };
                      }}
                    >
                      <input type="hidden" name="path" value={screen.path} />
                      <button
                        class="row-action"
                        type="submit"
                        disabled={linkedPending !== null}
                        aria-label={m.extp_enable({ name: screen.label })}
                      >
                        {#if linkedPending === screen.path}<Loader2 size={13} class="spin" />{/if}
                        {m.extp_activate()}
                      </button>
                    </form>
                    <form
                      method="POST"
                      action="?/deleteLinkedScreenPermanently"
                      use:enhance={({ cancel }) => {
                        if (!confirm(m.extp_delete_forever_confirm({ name: screen.label }))) {
                          cancel();
                          return;
                        }
                        linkedPending = screen.path;
                        return async ({ update }) => {
                          await update();
                          linkedPending = null;
                        };
                      }}
                    >
                      <input type="hidden" name="path" value={screen.path} />
                      <button
                        class="row-action danger"
                        type="submit"
                        disabled={linkedPending !== null}
                        aria-label={m.extp_delete_forever_aria({ name: screen.label })}
                      >
                        {m.common_delete()}
                      </button>
                    </form>
                  </div>
                {/if}
              </span>
            </div>
          </td>
          <td class="cell-desc" data-label={m.extp_col_description()}>
            {#if resolvedDesc}
              <p class="desc">{resolvedDesc}</p>
            {/if}
            <p class="desc"><code class="linked-path">{screen.path}</code></p>
            <p class="meta">{m.extp_linked_kind()}</p>
          </td>
          <td class="cell-health" data-label={m.extp_col_health()}>
            {@render healthMeter(screen.label, satelliteHealth(screen))}
          </td>
          <td class="cell-blank"></td>
          <td class="cell-sidebar" data-label={m.extp_col_sidebar()}>
            <span class="meta">{m.extp_inactive()}</span>
          </td>
        </tr>
      {/each}
      {/if}

      {#if visibleCount === 0}
        <tr class="row">
          <td class="cell-empty" colspan="5">
            {activeTab === 'inactive' ? m.extp_none_trashed() : m.extp_none_active()}
          </td>
        </tr>
      {/if}
    </tbody>
  </table>

  {#if data.selfUpdateConfig && tokenPanelOpen}
    <section class="token-panel" aria-labelledby="update-token-title">
      <div class="token-panel-head">
        <div class="token-panel-heading">
          <KeyRound size={16} aria-hidden="true" />
          <h2 id="update-token-title" class="token-panel-title">{m.extp_token_title()}</h2>
        </div>
        <button
          type="button"
          class="token-panel-close"
          aria-label={m.common_close()}
          onclick={() => (tokenPanelOpen = false)}
        >
          <X size={16} />
        </button>
      </div>
      <p class="intro">
        {data.selfUpdateConfig.source === 'stored' ? m.extp_token_configured_hint() : m.extp_token_intro()}
        <a
          class="token-external"
          href={cloudflareTokenTemplateUrl(data.selfUpdateConfig.workerName)}
          target="_blank"
          rel="noopener noreferrer"
        >
          {m.extp_token_create_link()} <ExternalLink size={12} />
        </a>
      </p>
      {#if form && 'tokenError' in form && form.tokenError}
        <p class="notice is-error" role="alert"><CircleAlert size={16} /> {form.tokenError}</p>
      {/if}
      <form
        class="linked-form"
        method="POST"
        action="?/saveUpdateToken"
        use:enhance={() => {
          tokenPending = true;
          return async ({ update }) => {
            await update();
            tokenPending = false;
          };
        }}
      >
        {#if data.updateMode === 'manual'}
          <input type="hidden" name="enableAuto" value="on" />
        {/if}
        <label class="field">
          <span class="field-label">{m.extp_token_label()}</span>
          <input
            type="password"
            name="token"
            placeholder={m.extp_token_placeholder()}
            required
            autocomplete="new-password"
            spellcheck="false"
          />
        </label>
        {#if !data.selfUpdateConfig.hasEnvAccountId}
          <label class="field">
            <span class="field-label">{m.extp_token_account_label()}</span>
            <input
              type="text"
              name="accountId"
              value={data.selfUpdateConfig.accountId}
              required
              autocomplete="off"
              spellcheck="false"
            />
          </label>
        {/if}
        {#if !data.selfUpdateConfig.hasEnvWorkerName}
          <label class="field">
            <span class="field-label">{m.extp_token_worker_label()}</span>
            <input
              type="text"
              name="workerName"
              value={data.selfUpdateConfig.workerName}
              required
              autocomplete="off"
              spellcheck="false"
            />
          </label>
        {/if}
        <button class="btn-primary" type="submit" disabled={tokenPending || tokenRemoving}>
          {#if tokenPending}<Loader2 size={16} class="spin" />{/if}
          {data.updateMode === 'manual' ? m.extp_token_save_enable() : m.extp_token_save()}
        </button>
      </form>
      {#if data.selfUpdateConfig.source === 'stored'}
        <form
          class="token-remove-form"
          method="POST"
          action="?/clearUpdateToken"
          use:enhance={() => {
            tokenRemoving = true;
            return async ({ update }) => {
              await update();
              tokenRemoving = false;
            };
          }}
        >
          <button class="row-action is-danger" type="submit" disabled={tokenRemoving || tokenPending}>
            {#if tokenRemoving}<Loader2 size={14} class="spin" />{:else}<Trash2 size={14} />{/if}
            {m.extp_token_remove()}
          </button>
        </form>
      {/if}
    </section>
  {/if}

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

  {#if data.canManage && data.writable}
    <section class="linked" aria-labelledby="satellite-title">
      <h2 id="satellite-title" class="linked-title">{m.extp_satellite_title()}</h2>
      <p class="intro">{m.extp_satellite_intro()}</p>
      {#if form && 'satelliteError' in form && form.satelliteError}
        <p class="notice is-error" role="alert"><CircleAlert size={16} /> {form.satelliteError}</p>
      {/if}
      {#if form && 'satelliteInstalled' in form && form.satelliteInstalled}
        <p class="notice is-success" role="status">
          {m.extp_satellite_installed({
            name: form.satelliteInstalled.name,
            version: form.satelliteInstalled.version,
            count: String(form.satelliteInstalled.count)
          })}
        </p>
      {/if}
      {#if activeLinked.length < LINKED_SCREENS_MAX}
        <form
          class="linked-form"
          method="POST"
          action="?/installSatelliteExtension"
          use:enhance={() => {
            satellitePending = true;
            return async ({ update }) => {
              await update();
              satellitePending = false;
            };
          }}
        >
          <label class="field">
            <span class="field-label">{m.extp_satellite_path()}</span>
            <input
              type="text"
              name="mountPath"
              maxlength={LINKED_SCREEN_PATH_MAX}
              placeholder="/admin/crm"
              required
              autocomplete="off"
              spellcheck="false"
            />
          </label>
          <button class="btn-primary" type="submit" disabled={satellitePending}>
            {#if satellitePending}<Loader2 size={16} class="spin" />{:else}<Download size={16} />{/if}
            {m.extp_satellite_install()}
          </button>
        </form>
      {/if}
    </section>

    <section class="linked" aria-labelledby="linked-title">
      <h2 id="linked-title" class="linked-title">{m.extp_linked_title()}</h2>
      <p class="intro">{m.extp_linked_intro()}</p>
      {#if form && 'linkedScreenError' in form && form.linkedScreenError}
        <p class="notice is-error" role="alert"><CircleAlert size={16} /> {form.linkedScreenError}</p>
      {/if}
      {#if activeLinked.length < LINKED_SCREENS_MAX}
        <form
          class="linked-form"
          method="POST"
          action="?/addLinkedScreen"
          use:enhance={() => {
            linkedPending = 'add';
            return async ({ update }) => {
              await update();
              linkedPending = null;
            };
          }}
        >
          <label class="field">
            <span class="field-label">{m.extp_linked_label()}</span>
            <input type="text" name="label" maxlength={LINKED_SCREEN_LABEL_MAX} required autocomplete="off" />
          </label>
          <label class="field">
            <span class="field-label">{m.extp_linked_path()}</span>
            <input
              type="text"
              name="path"
              maxlength={LINKED_SCREEN_PATH_MAX}
              required
              autocomplete="off"
              spellcheck="false"
              aria-describedby="linked-path-help"
            />
          </label>
          <label class="field field-version">
            <span class="field-label">{m.extp_linked_version()}</span>
            <input
              type="text"
              name="version"
              maxlength={32}
              placeholder="1.0.0"
              required
              autocomplete="off"
              spellcheck="false"
            />
          </label>
          <button class="btn-primary" type="submit" disabled={linkedPending !== null}>
            {#if linkedPending === 'add'}<Loader2 size={16} class="spin" />{:else}<Plus size={16} />{/if}
            {m.extp_linked_add()}
          </button>
        </form>
        <p id="linked-path-help" class="meta">{m.extp_linked_path_help({ example: '/admin/catalogue' })}</p>
      {:else}
        <p class="meta">{m.extp_linked_full({ max: LINKED_SCREENS_MAX })}</p>
      {/if}
    </section>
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
    max-width: 1220px;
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

  .filter-tabs {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }

  .filter-tab {
    margin: 0;
    padding: 6px 12px;
    border: 1px solid transparent;
    border-radius: var(--radius-full);
    background: transparent;
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    color: var(--color-text-secondary);
    cursor: pointer;
    transition: background 150ms ease, color 150ms ease, border-color 150ms ease;
  }

  .filter-tab:hover {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .filter-tab.is-active {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .filter-tab:focus-visible {
    outline: 2px solid var(--color-border-focus);
    outline-offset: 2px;
  }

  .row.is-active-ext td:first-child {
    box-shadow: inset 3px 0 0 var(--color-primary);
  }

  .row.is-inactive-ext {
    background: color-mix(in srgb, var(--color-bg-secondary) 55%, transparent);
  }

  .row.is-inactive-ext .name,
  .row.is-inactive-ext .desc {
    opacity: 0.72;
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

  a.name {
    text-decoration: none;
  }

  a.name:hover {
    text-decoration: underline;
  }

  a.name:focus-visible {
    outline: 2px solid var(--color-border-focus);
    outline-offset: 2px;
    border-radius: 2px;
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

  .meta.is-warn {
    color: var(--color-warning);
    font-weight: 600;
  }

  .cell-health {
    width: 210px;
  }

  .health-loading {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin: 0;
  }

  .health-box {
    display: grid;
    gap: 6px;
  }

  .health-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .health-score {
    font-size: 13px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .health-score.is-healthy {
    color: var(--color-success);
  }

  .health-score.is-warning {
    color: var(--color-warning);
  }

  .health-score.is-critical {
    color: var(--color-error);
  }

  .health-badge {
    padding: 1px 8px;
    border-radius: var(--radius-full);
    font-size: 11px;
    font-weight: 600;
    line-height: 1.5;
  }

  .health-badge.is-healthy {
    background: var(--color-success-bg);
    color: var(--color-success);
  }

  .health-badge.is-warning {
    background: var(--color-warning-bg);
    color: var(--color-warning);
  }

  .health-badge.is-critical {
    background: var(--color-error-bg);
    color: var(--color-error);
  }

  .health-track {
    position: relative;
    height: 7px;
    width: 100%;
    overflow: hidden;
    border-radius: var(--radius-full);
    background: var(--color-bg-tertiary);
  }

  .health-fill {
    display: block;
    height: 100%;
    border-radius: var(--radius-full);
    transition: width 240ms ease-out;
  }

  .health-fill.is-healthy {
    background: var(--color-success);
  }

  .health-fill.is-warning {
    background: var(--color-warning);
  }

  .health-fill.is-critical {
    background: var(--color-error);
  }

  .health-reasons {
    display: grid;
    gap: 2px;
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: 12px;
    line-height: 1.4;
    color: var(--color-text-muted);
  }

  .health-reasons li.is-warn {
    color: var(--color-warning);
  }

  .health-reasons li.is-crit {
    color: var(--color-error);
  }

  .field-version {
    flex: 0 1 130px;
  }

  .row-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
  }

  .row-actions form {
    display: inline-flex;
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
    text-decoration: none;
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
    width: 220px;
  }

  .auto-control {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .auto-control .meta {
    margin: 0;
  }

  /* Interrupteur et libellé d'état sur une seule ligne, dans toutes les langues. */
  .cell-sidebar {
    width: 190px;
    white-space: nowrap;
  }

  .cell-auto form {
    display: inline-flex;
    flex-shrink: 0;
  }

  .cell-sidebar form {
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
    flex-shrink: 0;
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

  .token-link {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--color-text-secondary);
    font-size: 12.5px;
    font-weight: 500;
    text-decoration: underline;
    text-underline-offset: 2px;
    cursor: pointer;
  }

  .token-link:hover {
    color: var(--color-text-primary);
  }

  .token-panel {
    margin-top: 16px;
    padding: 18px 20px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-xl);
    background: var(--color-bg-secondary);
  }

  .token-panel-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 8px;
  }

  .token-panel-heading {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    color: var(--color-text-primary);
  }

  .token-panel-title {
    margin: 0;
    font-size: 15px;
    font-weight: 650;
  }

  .token-panel-close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--color-text-secondary);
    cursor: pointer;
  }

  .token-panel-close:hover {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .token-external {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    margin-left: 6px;
    color: var(--color-text-primary);
    font-weight: 500;
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .token-remove-form {
    margin-top: 12px;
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

  .linked {
    margin-top: 28px;
  }

  .linked-title {
    margin: 0 0 10px;
    font-size: 15px;
    font-weight: 650;
    color: var(--color-text-primary);
  }

  .linked-path {
    overflow-wrap: anywhere;
    font-size: 13px;
    color: var(--color-text-secondary);
  }

  .linked-form {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 12px;
    margin-top: 16px;
  }

  .field {
    display: flex;
    flex: 1 1 220px;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  .field-label {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .field input {
    width: 100%;
    padding: 10px 12px;
    border: 1px solid var(--color-border);
    border-radius: 10px;
    background: var(--color-bg-primary);
    color: var(--color-text-primary);
    font: 400 14px/1.4 ui-sans-serif, system-ui, sans-serif;
  }

  .field input:focus-visible {
    outline: 2px solid var(--color-border-focus);
    outline-offset: 1px;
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

    .cell-blank {
      display: none;
    }

    /* Les largeurs de colonne du tableau ne valent plus : chaque cellule occupe la ligne. */
    .cell-health,
    .cell-auto,
    .cell-sidebar {
      width: 100%;
    }

    .cell-name {
      min-width: 0;
    }

    .name-block {
      min-width: 0;
    }

    .name {
      overflow-wrap: anywhere;
    }

    /* Cibles tactiles de 44 px au moins. */
    .add-link,
    .row-action,
    .whats-new,
    .btn-primary,
    .field input {
      min-height: 44px;
    }

    a.name {
      display: inline-flex;
      align-items: center;
      min-height: 44px;
    }

    .notes summary,
    .rules summary {
      padding: 12px 0;
    }

    /* L'interrupteur garde sa taille ; sa zone de toucher déborde autour de lui. */
    .toggle::before {
      content: '';
      position: absolute;
      inset: -12px -3px;
    }

    .cell-auto form,
    .cell-sidebar form {
      margin: 12px 8px 12px 3px;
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
