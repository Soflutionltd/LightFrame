<!--
  LIGHTFRAME - Sauvegardes du site : archive à télécharger, copies programmées, restauration.
-->
<script lang="ts">
  import { untrack } from 'svelte';
  import { enhance } from '$app/forms';
  import { invalidateAll } from '$app/navigation';
  import { page } from '$app/state';
  import { AppTopbar } from '#lib/components/app/index.js';
  import FolderBackupCard from '#lib/components/app/backups/FolderBackupCard.svelte';
  import { Archive, Cloud, Download, History, Loader2, RotateCcw, TriangleAlert, Upload } from '#lib/components/icons.js';
  import { backupErrorText } from '#lib/backup-errors.js';
  import { fileSize, getLocale } from '#lib/i18n.js';
  import { m } from '#lib/paraglide/messages.js';
  import { ui } from '#lib/stores/index.js';
  import { ArchiveError, downloadArchive, uploadArchive, type ArchiveProgress } from '#lib/utils/backup-archive.js';
  import type { BackupTarget, CheckpointReason } from '#lib/utils/backup-format.js';
  import { ZipFormatError } from '#lib/utils/zip-reader.js';
  import type { ActionData, PageData } from './$types';

  type Run = PageData['runs'][number];
  type Snapshot = { snapshotId: string; createdAt: string; source: string; siteName: string; files: number; bytes: number };

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let siteId = $derived(page.params.siteId ?? '');
  let base = $derived(page.url.pathname.replace(/\/$/, ''));

  /** Historique : celui du chargement, puis celui que rend chaque étape d'avancement. */
  let polled = $state<Run[] | null>(null);
  let runs = $derived(polled ?? data.runs);
  /** Le point pris par une restauration avance avec elle ; les autres points avancent comme une sauvegarde. */
  const withRestore = (run: Run) => run.source === 'pre-restore' && (run.reason === null || run.reason === 'restore');
  let active = $derived(runs.find((run) => run.state === 'running' && !withRestore(run)) ?? null);
  let points = $derived(runs.filter((run) => run.kind === 'backup' && run.source === 'pre-restore').slice(0, 10));
  /** Point pris par la dernière restauration réussie : le restaurer annule cette restauration. */
  let lastRestore = $derived(runs.find((run) => run.kind === 'restore'));
  let restoredAt = $derived(lastRestore?.state === 'done' ? lastRestore.startedAt : null);
  let undoPoint = $derived(
    restoredAt ? (points.find((run) => run.reason === 'restore' && run.state === 'done' && run.startedAt >= restoredAt) ?? null) : null
  );

  // Champs du formulaire : valeur de départ lue une fois, la saisie fait foi ensuite.
  const initial = untrack(() => data.settings);
  let s3Enabled = $state(initial.s3Enabled);
  let frequency = $state(initial.frequency);
  let fullFrequency = $state(initial.fullFrequency);
  /** Type de la sauvegarde lancée à la main. */
  let nowMode = $state<'full' | 'incremental'>('incremental');
  let archive = $state<{ kind: 'download' | 'upload'; progress: ArchiveProgress } | null>(null);
  let restoring = $state<string | null>(null);
  let uploaded = $state<(Snapshot & { from: 'archive' | 'folder' }) | null>(null);
  let found = $state<{ target: BackupTarget; snapshots: Snapshot[] } | null>(null);
  let searching = $state<BackupTarget | null>(null);

  const dateFormat = new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium', timeStyle: 'short' });
  const when = (iso: string) => dateFormat.format(new Date(iso));

  const TARGET_LABELS: Record<BackupTarget, () => string> = { r2: m.bk_target_r2, s3: m.bk_target_s3 };

  const MODE_LABELS: Record<Run['mode'], () => string> = { full: m.bk_mode_full, incremental: m.bk_mode_incremental };

  const REASON_LABELS: Record<CheckpointReason, () => string> = {
    restore: m.bk_reason_restore,
    update: m.bk_reason_update,
    import: m.bk_reason_import,
    delete: m.bk_reason_delete,
    ai: m.bk_reason_ai,
    styles: m.bk_reason_styles
  };

  function runTitle(run: Run): string {
    if (run.kind === 'restore') return m.bk_run_restore();
    if (run.source === 'pre-restore') return run.reason ? `${m.bk_run_point()} · ${REASON_LABELS[run.reason]()}` : m.bk_run_guard();
    if (run.source === 'upload') return m.bk_run_upload();
    return run.source === 'schedule' ? m.bk_run_schedule() : m.bk_run_manual();
  }

  function phaseText(run: Run): string {
    if (run.phase === 'guard') return m.bk_phase_guard();
    if (run.phase === 'data') return run.kind === 'restore' ? m.bk_phase_restore_data() : m.bk_phase_data();
    if (run.phase === 'files') return m.bk_phase_files({ done: run.filesDone, total: run.filesTotal });
    return m.bk_phase_finish();
  }

  function archiveErrorText(cause: unknown): string {
    if (cause instanceof ZipFormatError) return cause.code === 'compressed' ? m.bk_err_zip_compressed() : m.bk_err_not_backup();
    if (cause instanceof ArchiveError) return cause.code === 'no_manifest' ? m.bk_err_not_backup() : backupErrorText(cause.message);
    return m.bk_err_internal({ detail: cause instanceof Error ? cause.message : String(cause) });
  }

  // Tant qu'une exécution tourne, la page la fait avancer étape par étape.
  $effect(() => {
    if (!active) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const advance = async () => {
      const response = await fetch(`${base}/advance`, { method: 'POST' });
      if (stopped) return;
      if (response.ok) {
        const body = (await response.json()) as { runs: Run[] };
        polled = body.runs;
        if (!body.runs.some((run) => run.state === 'running')) {
          await invalidateAll();
          polled = null;
          return;
        }
      }
      timer = setTimeout(advance, 1500);
    };
    timer = setTimeout(advance, 400);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  });

  $effect(() => {
    if (!form) return;
    if ('error' in form && form.error) ui.error(form.error);
    else if (form.action === 'settings') ui.success(m.bk_settings_saved());
    else if (form.action === 'test') ui.success(m.bk_test_ok());
    else if (form.action === 'restore') {
      restoring = null;
      uploaded = null;
      found = null;
    }
  });

  async function handleDownload() {
    archive = { kind: 'download', progress: { done: 0, total: 0 } };
    try {
      const { missing } = await downloadArchive(base, (progress) => archive && (archive.progress = progress));
      ui.success(missing > 0 ? m.bk_download_missing({ count: missing }) : m.bk_download_done());
    } catch (cause) {
      ui.error(archiveErrorText(cause));
    } finally {
      archive = null;
    }
  }

  async function handleUpload(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    archive = { kind: 'upload', progress: { done: 0, total: 0 } };
    try {
      const sent = await uploadArchive(file, base, (progress) => archive && (archive.progress = progress));
      uploaded = { ...sent, source: 'upload', files: archive.progress.total, bytes: file.size, from: 'archive' };
      restoring = sent.snapshotId;
    } catch (cause) {
      ui.error(archiveErrorText(cause));
    } finally {
      archive = null;
    }
  }

  async function handleSearch(target: BackupTarget) {
    searching = target;
    try {
      const response = await fetch(`${base}/snapshots?target=${target}`);
      const body = (await response.json().catch(() => null)) as { snapshots?: Snapshot[]; message?: string } | null;
      if (!response.ok || !body?.snapshots) {
        ui.error(body?.message ?? m.bk_unavailable());
        return;
      }
      found = { target, snapshots: body.snapshots };
    } catch (cause) {
      // Seule une coupure réseau arrive ici : le message du navigateur n'est pas traduit.
      ui.error(m.bk_err_internal({ detail: cause instanceof Error ? cause.message : String(cause) }));
    } finally {
      searching = null;
    }
  }
</script>

<svelte:head>
  <title>{m.nav_backups()} | Lightframe</title>
</svelte:head>

<AppTopbar title={m.nav_backups()} description={m.bk_description()} {siteId} siteSlug={data.siteSlug} monoSite={data.monoSite} />

{#snippet restoreForm(target: BackupTarget, snapshot: { snapshotId: string; createdAt: string; siteName: string })}
  <form class="confirm" method="POST" action="?/restore" use:enhance>
    <input type="hidden" name="target" value={target} />
    <input type="hidden" name="snapshotId" value={snapshot.snapshotId} />
    <p class="confirm-title"><TriangleAlert size={16} /> {m.bk_restore_title({ date: when(snapshot.createdAt) })}</p>
    <p class="confirm-text">{m.bk_restore_text({ site: snapshot.siteName })}</p>
    <label class="check">
      <input type="checkbox" name="confirm" required />
      <span>{m.bk_restore_confirm()}</span>
    </label>
    <div class="row">
      <button type="submit" class="btn btn-danger" disabled={active !== null}><RotateCcw size={16} /> {m.bk_restore_action()}</button>
      <button type="button" class="btn btn-secondary" onclick={() => ((restoring = null), (uploaded = null))}>{m.common_cancel()}</button>
    </div>
  </form>
{/snippet}

<div class="backup-page">
  {#if !data.available}
    <article class="card">
      <h2 class="card-title">{m.nav_backups()}</h2>
      <p class="card-desc">{m.bk_unavailable()}</p>
    </article>
  {:else}
    {#if active}
      <article class="card running" role="status">
        <h2 class="card-title"><Loader2 size={18} class="spin" /> {runTitle(active)} · {TARGET_LABELS[active.target]()}</h2>
        <p class="card-desc">{phaseText(active)}</p>
        {#if active.filesTotal > 0}
          <progress value={active.filesDone} max={active.filesTotal}></progress>
        {/if}
        <p class="hint">{m.bk_running_hint()}</p>
        <form method="POST" action="?/cancel" use:enhance>
          <button type="submit" class="btn btn-secondary">{m.bk_cancel()}</button>
        </form>
      </article>
    {/if}

    <article class="card">
      <h2 class="card-title"><Download size={18} /> {m.bk_archive_title()}</h2>
      <p class="card-desc">{m.bk_archive_text()}</p>
      <p class="hint">{m.bk_sensitive()}</p>
      {#if archive}
        <div role="status">
          <p class="card-desc">
            {archive.kind === 'download' ? m.bk_archive_building(archive.progress) : m.bk_archive_sending(archive.progress)}
          </p>
          <progress value={archive.progress.done} max={Math.max(archive.progress.total, 1)}></progress>
          <p class="hint">{m.bk_keep_open()}</p>
        </div>
      {:else}
        <div class="row">
          <button type="button" class="btn btn-primary" onclick={handleDownload}><Download size={18} /> {m.bk_archive_download()}</button>
          <label class="btn btn-secondary">
            <Upload size={18} /> {m.bk_archive_restore()}
            <input type="file" accept=".zip,application/zip" class="visually-hidden" onchange={handleUpload} disabled={active !== null} />
          </label>
        </div>
      {/if}
      {#if uploaded?.from === 'archive' && restoring === uploaded.snapshotId}
        {@render restoreForm('r2', uploaded)}
      {/if}
    </article>

    <FolderBackupCard
      {base}
      {siteId}
      siteSlug={data.siteSlug}
      disabled={active !== null}
      onuploaded={(snapshot) => {
        uploaded = { ...snapshot, source: 'upload', from: 'folder' };
        restoring = snapshot.snapshotId;
      }}
    />
    {#if uploaded?.from === 'folder' && restoring === uploaded.snapshotId}
      {@render restoreForm('r2', uploaded)}
    {/if}

    <article class="card">
      <h2 class="card-title"><History size={18} /> {m.bk_points_title()}</h2>
      <p class="card-desc">{m.bk_points_text()}</p>
      {#if !data.settings.checkpointsEnabled}
        <p class="hint">{m.bk_points_off()}</p>
      {/if}
      {#if undoPoint && restoredAt}
        {#if restoring === undoPoint.snapshotId}
          {@render restoreForm('r2', { snapshotId: undoPoint.snapshotId, createdAt: undoPoint.startedAt, siteName: data.siteName })}
        {:else}
          <div class="row">
            <button type="button" class="btn btn-primary" onclick={() => (restoring = undoPoint?.snapshotId ?? null)} disabled={active !== null}>
              <RotateCcw size={16} /> {m.bk_points_undo()}
            </button>
          </div>
          <p class="hint">{m.bk_points_undo_help({ date: when(restoredAt) })}</p>
        {/if}
      {/if}
      {#if points.length === 0}
        <p class="card-desc">{m.bk_points_empty()}</p>
      {:else}
        <ul class="runs">
          {#each points as point (point.id)}
            <li>
              <div class="run-head">
                <span class="run-title">{point.reason ? REASON_LABELS[point.reason]() : m.bk_run_guard()}</span>
                <span class="run-meta">{when(point.startedAt)}</span>
                <span class={['state', `state-${point.state}`]}>
                  {point.state === 'done' ? m.bk_state_done() : point.state === 'failed' ? m.bk_state_failed() : m.bk_state_running()}
                </span>
              </div>
              {#if point.error}
                <p class="run-error">{backupErrorText(point.error)}</p>
              {/if}
              {#if point.state === 'done' && point !== undoPoint}
                {#if restoring === point.snapshotId}
                  {@render restoreForm('r2', { snapshotId: point.snapshotId, createdAt: point.startedAt, siteName: data.siteName })}
                {:else}
                  <button type="button" class="btn btn-secondary btn-small" onclick={() => (restoring = point.snapshotId)} disabled={active !== null}>
                    <RotateCcw size={14} /> {m.bk_restore_open()}
                  </button>
                {/if}
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
      <p class="hint">{m.bk_points_keep()}</p>
    </article>

    <article class="card">
      <h2 class="card-title"><Archive size={18} /> {m.bk_now_title()}</h2>
      <p class="card-desc">{m.bk_now_text()}</p>
      <fieldset class="modes">
        <legend class="field-label">{m.bk_now_mode()}</legend>
        <label class="mode"><input type="radio" value="incremental" bind:group={nowMode} /> {m.bk_mode_incremental()}</label>
        <label class="mode"><input type="radio" value="full" bind:group={nowMode} /> {m.bk_mode_full()}</label>
      </fieldset>
      <div class="row">
        {#if data.settings.r2Enabled}
          <form method="POST" action="?/start" use:enhance>
            <input type="hidden" name="target" value="r2" />
            <input type="hidden" name="mode" value={nowMode} />
            <button type="submit" class="btn btn-secondary" disabled={active !== null}><Archive size={16} /> {m.bk_now_r2()}</button>
          </form>
        {/if}
        {#if data.settings.s3Enabled}
          <form method="POST" action="?/start" use:enhance>
            <input type="hidden" name="target" value="s3" />
            <input type="hidden" name="mode" value={nowMode} />
            <button type="submit" class="btn btn-secondary" disabled={active !== null}><Cloud size={16} /> {m.bk_now_s3()}</button>
          </form>
        {/if}
      </div>
    </article>

    <form class="card" method="POST" action="?/settings" use:enhance={() => ({ update }) => update({ reset: false })}>
      <h2 class="card-title">{m.bk_settings_title()}</h2>
      <p class="card-desc">{m.bk_settings_text()}</p>

      <label class="check">
        <input type="checkbox" name="checkpointsEnabled" checked={data.settings.checkpointsEnabled} />
        <span>
          <strong>{m.bk_points_setting()}</strong>
          <small>{m.bk_points_setting_help()}</small>
        </span>
      </label>

      <div class="grid">
        <label class="field">
          <span class="field-label">{m.bk_full_frequency()}</span>
          <select name="fullFrequency" bind:value={fullFrequency}>
            <option value="off">{m.bk_frequency_off()}</option>
            <option value="weekly">{m.bk_frequency_weekly()}</option>
            <option value="monthly">{m.bk_frequency_monthly()}</option>
          </select>
          <small>{fullFrequency === 'off' && frequency !== 'off' ? m.bk_auto_full_hint() : m.bk_full_help()}</small>
        </label>
        <label class="field">
          <span class="field-label">{m.bk_incremental_frequency()}</span>
          <select name="frequency" bind:value={frequency}>
            <option value="off">{m.bk_frequency_off()}</option>
            <option value="hourly">{m.bk_frequency_hourly()}</option>
            <option value="daily">{m.bk_frequency_daily()}</option>
            <option value="weekly">{m.bk_frequency_weekly()}</option>
          </select>
          <small>{frequency === 'hourly' ? m.bk_hourly_hint() : m.bk_incremental_help()}</small>
        </label>
        <label class="field">
          <span class="field-label">{m.bk_keep()}</span>
          <input type="number" name="keepCount" min="1" max="90" value={data.settings.keepCount} required />
          <small>{m.bk_keep_help()}</small>
        </label>
      </div>

      <label class="check">
        <input type="checkbox" name="r2Enabled" checked={data.settings.r2Enabled} />
        <span>
          <strong>{m.bk_target_r2()}</strong>
          <small>{m.bk_r2_help()}</small>
        </span>
      </label>
      <label class="check">
        <input type="checkbox" name="s3Enabled" bind:checked={s3Enabled} />
        <span>
          <strong>{m.bk_target_s3()}</strong>
          <small>{m.bk_s3_help()}</small>
        </span>
      </label>

      {#if s3Enabled}
        <div class="grid">
          <label class="field wide">
            <span class="field-label">{m.bk_s3_endpoint()}</span>
            <input type="url" name="s3Endpoint" value={data.settings.s3Endpoint} placeholder="https://s3.eu-central-003.backblazeb2.com" required />
          </label>
          <label class="field">
            <span class="field-label">{m.bk_s3_bucket()}</span>
            <input type="text" name="s3Bucket" value={data.settings.s3Bucket} required />
          </label>
          <label class="field">
            <span class="field-label">{m.bk_s3_region()}</span>
            <input type="text" name="s3Region" value={data.settings.s3Region} placeholder="auto" />
          </label>
          <label class="field wide">
            <span class="field-label">{m.bk_s3_prefix()}</span>
            <input type="text" name="s3Prefix" value={data.settings.s3Prefix} placeholder="lightframe/backups" />
            <small>{m.bk_s3_prefix_help()}</small>
          </label>
          <label class="field">
            <span class="field-label">{m.bk_s3_key_id()}</span>
            <input type="text" name="s3AccessKeyId" value={data.settings.s3AccessKeyId} autocomplete="off" required />
          </label>
          <label class="field">
            <span class="field-label">{m.bk_s3_secret()}</span>
            <input
              type="password"
              name="s3Secret"
              autocomplete="new-password"
              placeholder={data.settings.s3HasSecret ? m.bk_s3_secret_kept() : ''}
              required={!data.settings.s3HasSecret}
            />
            <small>{m.bk_s3_secret_help()}</small>
          </label>
        </div>
      {/if}

      <label class="field">
        <span class="field-label">{m.bk_notify()}</span>
        <input type="email" name="notifyEmail" value={data.settings.notifyEmail} />
        <small>{data.emailConfigured ? m.bk_notify_help() : m.bk_notify_no_email()}</small>
      </label>

      {#if frequency !== 'off' || fullFrequency !== 'off'}
        <p class="hint">{m.bk_plan_hint()}</p>
      {/if}

      <div class="row">
        <button type="submit" class="btn btn-primary">{m.common_save()}</button>
        {#if data.settings.s3Enabled && data.settings.s3HasSecret}
          <button type="submit" class="btn btn-secondary" formaction="?/test" formnovalidate>{m.bk_test()}</button>
        {/if}
      </div>
    </form>

    <article class="card">
      <h2 class="card-title">{m.bk_history_title()}</h2>
      {#if runs.length === 0}
        <p class="card-desc">{m.bk_history_empty()}</p>
      {:else}
        <ul class="runs">
          {#each runs as run (run.id)}
            <li>
              <div class="run-head">
                <span class="run-title">{runTitle(run)}</span>
                <span class="run-meta">
                  {#if run.kind === 'backup'}{MODE_LABELS[run.mode]()} · {/if}{TARGET_LABELS[run.target]()} · {when(run.startedAt)}
                </span>
                <span class={['state', `state-${run.state}`]}>
                  {run.state === 'done' ? m.bk_state_done() : run.state === 'failed' ? m.bk_state_failed() : m.bk_state_running()}
                </span>
              </div>
              {#if run.state === 'done' && run.kind === 'backup'}
                <p class="run-detail">{m.bk_run_size({ count: run.filesTotal, size: fileSize(run.bytesTotal) })}</p>
              {/if}
              {#if run.error}
                <p class="run-error">{backupErrorText(run.error)}</p>
              {/if}
              <!-- Un point de restauration se restaure depuis sa carte, plus haut. -->
              {#if run.state === 'done' && run.kind === 'backup' && run.source !== 'pre-restore'}
                {#if restoring === run.snapshotId}
                  {@render restoreForm(run.target, { snapshotId: run.snapshotId, createdAt: run.startedAt, siteName: data.siteName })}
                {:else}
                  <button type="button" class="btn btn-secondary btn-small" onclick={() => (restoring = run.snapshotId)} disabled={active !== null}>
                    <RotateCcw size={14} /> {m.bk_restore_open()}
                  </button>
                {/if}
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    </article>

    <article class="card">
      <h2 class="card-title">{m.bk_find_title()}</h2>
      <p class="card-desc">{m.bk_find_text()}</p>
      <div class="row">
        <button type="button" class="btn btn-secondary" onclick={() => handleSearch('r2')} disabled={searching !== null}>
          {#if searching === 'r2'}<Loader2 size={16} class="spin" />{:else}<Archive size={16} />{/if}
          {m.bk_find_r2()}
        </button>
        {#if data.settings.s3HasSecret}
          <button type="button" class="btn btn-secondary" onclick={() => handleSearch('s3')} disabled={searching !== null}>
            {#if searching === 's3'}<Loader2 size={16} class="spin" />{:else}<Cloud size={16} />{/if}
            {m.bk_find_s3()}
          </button>
        {/if}
      </div>
      {#if found}
        {#if found.snapshots.length === 0}
          <p class="card-desc">{m.bk_find_none()}</p>
        {:else}
          <ul class="runs">
            {#each found.snapshots as snapshot (snapshot.snapshotId)}
              <li>
                <div class="run-head">
                  <span class="run-title">{snapshot.siteName}</span>
                  <span class="run-meta">{when(snapshot.createdAt)} · {m.bk_run_size({ count: snapshot.files, size: fileSize(snapshot.bytes) })}</span>
                </div>
                {#if restoring === snapshot.snapshotId}
                  {@render restoreForm(found.target, snapshot)}
                {:else}
                  <button type="button" class="btn btn-secondary btn-small" onclick={() => (restoring = snapshot.snapshotId)} disabled={active !== null}>
                    <RotateCcw size={14} /> {m.bk_restore_open()}
                  </button>
                {/if}
              </li>
            {/each}
          </ul>
        {/if}
      {/if}
    </article>
  {/if}
</div>

<style>
  .backup-page {
    display: flex;
    flex-direction: column;
    gap: 24px;
    padding: 32px;
    max-width: 760px;
  }

  .backup-page :global(.card) {
    display: flex;
    flex-direction: column;
    gap: 14px;
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    padding: 28px 32px;
    box-shadow: var(--shadow-xs);
  }

  .backup-page :global(.card.running) {
    border-color: var(--color-primary);
  }

  .backup-page :global(.card-title) {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0;
    font-size: 17px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .backup-page :global(.card-desc) {
    margin: 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--color-text-secondary);
  }

  .backup-page :global(.hint),
  .backup-page :global(small) {
    margin: 0;
    font-size: 13px;
    line-height: 1.5;
    color: var(--color-text-muted);
  }

  .backup-page :global(.row) {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }

  .backup-page :global(.grid) {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 14px;
  }

  .backup-page :global(.field) {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  .backup-page :global(.field.wide) {
    grid-column: 1 / -1;
  }

  .backup-page :global(.field-label) {
    font-size: 13px;
    font-weight: 500;
    color: var(--color-text-primary);
  }

  .backup-page :global(.field input),
  .backup-page :global(.field select) {
    width: 100%;
    padding: 9px 12px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-bg-primary);
    color: var(--color-text-primary);
    font: inherit;
    font-size: 14px;
  }

  .backup-page :global(.field input:focus-visible),
  .backup-page :global(.field select:focus-visible) {
    outline: 2px solid var(--color-primary);
    outline-offset: 1px;
  }

  .check {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    font-size: 14px;
    color: var(--color-text-primary);
  }

  .check input {
    margin-top: 3px;
  }

  .modes {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 18px;
    margin: 0;
    padding: 0;
    border: 0;
  }

  .modes legend {
    float: left;
    margin-right: 4px;
    padding: 0;
  }

  .mode {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    font-size: 14px;
    color: var(--color-text-primary);
    cursor: pointer;
  }

  .check span {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .backup-page :global(.btn-small) {
    align-self: flex-start;
    min-height: 32px;
    padding: 0 12px;
    font-size: 13px;
  }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .backup-page :global(progress) {
    width: 100%;
    height: 8px;
    accent-color: var(--color-primary);
  }

  .runs {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .runs li {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 14px 0;
    border-bottom: 1px solid var(--color-border);
  }

  .runs li:last-child {
    border-bottom: none;
    padding-bottom: 0;
  }

  .run-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 12px;
  }

  .run-title {
    font-size: 14px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .run-meta,
  .run-detail {
    margin: 0;
    font-size: 13px;
    color: var(--color-text-secondary);
  }

  .state {
    margin-left: auto;
    padding: 2px 10px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 600;
    background: var(--color-bg-secondary);
    color: var(--color-text-secondary);
  }

  .state-done {
    background: color-mix(in srgb, var(--color-success) 14%, transparent);
    color: var(--color-success);
  }

  .state-failed {
    background: color-mix(in srgb, var(--color-error) 14%, transparent);
    color: var(--color-error);
  }

  .run-error {
    margin: 0;
    font-size: 13px;
    line-height: 1.5;
    color: var(--color-error);
    overflow-wrap: anywhere;
  }

  .confirm {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 16px;
    border: 1px solid var(--color-error);
    border-radius: var(--radius-md);
  }

  .confirm-title {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .confirm-text {
    margin: 0;
    font-size: 13px;
    line-height: 1.6;
    color: var(--color-text-secondary);
  }

 :global(.spin) {
    animation: backup-spin 0.9s linear infinite;
  }

 @keyframes backup-spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
   :global(.spin) {
      animation: none;
    }
  }

  @media (max-width: 640px) {
    .backup-page {
      padding: 16px;
    }

    .backup-page :global(.card) {
      padding: 20px;
    }

    .backup-page :global(.grid) {
      grid-template-columns: minmax(0, 1fr);
    }

    .state {
      margin-left: 0;
    }
  }
</style>
