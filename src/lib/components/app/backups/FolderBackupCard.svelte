<!--
  LIGHTFRAME - Sauvegarde sur cet ordinateur : la personne choisit un dossier, le navigateur y copie
  le site à l'ouverture de l'admin, chaque jour ou chaque semaine, en ne prenant que ce qui a changé.
  Les copies du dossier se restaurent d'ici.
-->
<script lang="ts">
  import { Folder, Loader2, Monitor, RotateCcw } from '#lib/components/icons.js';
  import { backupErrorText } from '#lib/backup-errors.js';
  import { fileSize, getLocale } from '#lib/i18n.js';
  import { m } from '#lib/paraglide/messages.js';
  import { folderBackup, runFolderBackup, FolderAccessError } from '#lib/stores/folder-backup.svelte.js';
  import { ui } from '#lib/stores/index.js';
  import { ArchiveError, type ArchiveProgress } from '#lib/utils/backup-archive.js';
  import {
    cleanFolder,
    folderBackupSupported,
    folderPermission,
    listFolderSnapshots,
    pickBackupFolder,
    uploadFromFolder,
    type FolderSnapshot
  } from '#lib/utils/backup-folder.js';
  import {
    forgetFolderSettings,
    readFolderSettings,
    writeFolderSettings,
    FOLDER_FREQUENCIES,
    type FolderFrequency,
    type FolderSettings
  } from '#lib/utils/backup-folder-settings.js';

  type Uploaded = { snapshotId: string; createdAt: string; siteName: string; files: number; bytes: number };

  let {
    base,
    siteId,
    siteSlug,
    disabled,
    onuploaded
  }: { base: string; siteId: string; siteSlug: string; disabled: boolean; onuploaded: (snapshot: Uploaded) => void } = $props();

  /** Copies gardées par le ménage : environ un mois de copies quotidiennes. */
  const KEEP_COPIES = 30;

  const supported = folderBackupSupported();
  let settings = $state<FolderSettings | null>(null);
  let loaded = $state(false);
  let copies = $state<FolderSnapshot[] | null>(null);
  let busy = $state<'list' | 'clean' | null>(null);
  let sending = $state<ArchiveProgress | null>(null);

  const FREQUENCY_LABELS: Record<FolderFrequency, () => string> = {
    open: m.bk_folder_freq_open,
    daily: m.bk_frequency_daily,
    weekly: m.bk_frequency_weekly,
    off: m.bk_folder_freq_off
  };

  const dateFormat = new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium', timeStyle: 'short' });
  const when = (iso: string) => dateFormat.format(new Date(iso));

  function errorText(cause: unknown): string {
    if (cause instanceof FolderAccessError) return m.bk_folder_access();
    if (cause instanceof ArchiveError) return cause.code === 'no_manifest' ? m.bk_err_not_backup() : backupErrorText(cause.message);
    return m.bk_err_internal({ detail: cause instanceof Error ? cause.message : String(cause) });
  }

  $effect(() => {
    if (!supported || !siteId) return;
    void readFolderSettings(siteId).then((found) => {
      settings = found;
      loaded = true;
    });
  });

  async function choose() {
    try {
      const folder = await pickBackupFolder();
      if (!folder) return;
      settings = { folder, frequency: settings?.frequency ?? 'daily', lastRunAt: null };
      await writeFolderSettings(siteId, $state.snapshot(settings));
      copies = null;
      await copyNow();
    } catch (cause) {
      ui.error(errorText(cause));
    }
  }

  async function setFrequency(event: Event) {
    if (!settings) return;
    settings.frequency = (event.currentTarget as HTMLSelectElement).value as FolderFrequency;
    await writeFolderSettings(siteId, $state.snapshot(settings));
  }

  async function copyNow() {
    try {
      const result = await runFolderBackup(base, siteId, siteSlug, true);
      if (!result) return;
      settings = await readFolderSettings(siteId);
      ui.success(m.bk_folder_done({ count: result.downloaded }));
      if (copies) copies = await listFolderSnapshots((settings as FolderSettings).folder, siteSlug);
    } catch (cause) {
      ui.error(errorText(cause));
    }
  }

  async function withAccess<T>(work: (folder: FileSystemDirectoryHandle) => Promise<T>): Promise<T | null> {
    if (!settings) return null;
    if ((await folderPermission(settings.folder, true)) !== 'granted') throw new FolderAccessError();
    return work(settings.folder);
  }

  async function showCopies() {
    busy = 'list';
    try {
      copies = await withAccess((folder) => listFolderSnapshots(folder, siteSlug));
    } catch (cause) {
      ui.error(errorText(cause));
    } finally {
      busy = null;
    }
  }

  async function clean() {
    busy = 'clean';
    try {
      const removed = await withAccess((folder) => cleanFolder(folder, siteSlug, KEEP_COPIES));
      if (removed) ui.success(m.bk_folder_cleaned({ copies: removed.snapshots, files: removed.files }));
      if (copies) copies = await withAccess((folder) => listFolderSnapshots(folder, siteSlug));
    } catch (cause) {
      ui.error(errorText(cause));
    } finally {
      busy = null;
    }
  }

  async function restore(copy: FolderSnapshot) {
    sending = { done: 0, total: 0 };
    try {
      const sent = await withAccess((folder) => uploadFromFolder(base, folder, siteSlug, copy.snapshotId, (progress) => (sending = progress)));
      if (sent) onuploaded({ ...sent, files: copy.files, bytes: copy.bytes });
    } catch (cause) {
      ui.error(errorText(cause));
    } finally {
      sending = null;
    }
  }

  async function forget() {
    await forgetFolderSettings(siteId);
    settings = null;
    copies = null;
  }
</script>

<article class="card">
  <h2 class="card-title"><Monitor size={18} /> {m.bk_folder_title()}</h2>
  <p class="card-desc">{m.bk_folder_text()}</p>

  {#if !supported}
    <p class="hint">{m.bk_folder_unsupported()}</p>
  {:else if loaded && !settings}
    <div class="row">
      <button type="button" class="btn btn-primary" onclick={choose}><Folder size={18} /> {m.bk_folder_choose()}</button>
    </div>
    <p class="hint">{m.bk_folder_choose_hint()}</p>
  {:else if settings}
    <p class="card-desc"><Folder size={16} /> <strong>{settings.folder.name}</strong></p>
    <label class="field">
      <span class="field-label">{m.bk_folder_frequency()}</span>
      <select value={settings.frequency} onchange={setFrequency}>
        {#each FOLDER_FREQUENCIES as value (value)}
          <option {value}>{FREQUENCY_LABELS[value]()}</option>
        {/each}
      </select>
      <small>{m.bk_folder_frequency_help()}</small>
    </label>
    <p class="hint">{settings.lastRunAt ? m.bk_folder_last({ date: when(settings.lastRunAt) }) : m.bk_folder_never()}</p>

    {#if folderBackup.running && folderBackup.progress}
      <div role="status">
        <p class="card-desc">{m.bk_folder_running(folderBackup.progress)}</p>
        <progress value={folderBackup.progress.done} max={Math.max(folderBackup.progress.total, 1)}></progress>
        <p class="hint">{m.bk_keep_open()}</p>
      </div>
    {:else if sending}
      <div role="status">
        <p class="card-desc">{m.bk_archive_sending(sending)}</p>
        <progress value={sending.done} max={Math.max(sending.total, 1)}></progress>
        <p class="hint">{m.bk_keep_open()}</p>
      </div>
    {:else}
      <div class="row">
        <button type="button" class="btn btn-primary" onclick={copyNow}><Folder size={16} /> {m.bk_folder_now()}</button>
        <button type="button" class="btn btn-secondary" onclick={showCopies} disabled={busy !== null || disabled}>
          {#if busy === 'list'}<Loader2 size={16} class="spin" />{:else}<RotateCcw size={16} />{/if}
          {m.bk_folder_restore()}
        </button>
        <button type="button" class="btn btn-secondary" onclick={clean} disabled={busy !== null}>
          {#if busy === 'clean'}<Loader2 size={16} class="spin" />{/if}
          {m.bk_folder_clean()}
        </button>
        <button type="button" class="btn btn-ghost" onclick={choose}>{m.bk_folder_change()}</button>
        <button type="button" class="btn btn-ghost" onclick={forget}>{m.bk_folder_forget()}</button>
      </div>
      <p class="hint">{m.bk_folder_clean_help({ count: KEEP_COPIES })}</p>
    {/if}

    {#if copies}
      {#if copies.length === 0}
        <p class="card-desc">{m.bk_find_none()}</p>
      {:else}
        <ul class="copies">
          {#each copies as copy (copy.snapshotId)}
            <li>
              <span class="copy-title">{when(copy.createdAt)}</span>
              <span class="copy-meta">{m.bk_run_size({ count: copy.files, size: fileSize(copy.bytes) })}</span>
              <button type="button" class="btn btn-secondary btn-small" onclick={() => restore(copy)} disabled={disabled || sending !== null}>
                <RotateCcw size={14} /> {m.bk_restore_open()}
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    {/if}
  {/if}
</article>

<style>
  .copies {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .copies li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 12px;
    padding: 12px 0;
    border-bottom: 1px solid var(--color-border);
  }

  .copies li:last-child {
    border-bottom: none;
  }

  .copy-title {
    font-size: 14px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .copy-meta {
    font-size: 13px;
    color: var(--color-text-secondary);
  }

  .copies .btn-small {
    margin-left: auto;
  }
</style>
