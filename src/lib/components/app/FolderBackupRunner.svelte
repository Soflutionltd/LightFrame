<!--
  LIGHTFRAME - Copie automatique du site dans le dossier choisi sur cet ordinateur.
  Part toute seule à l'ouverture de l'admin quand elle est due ; ne prend que ce qui a changé.
  Après un redémarrage du navigateur, l'accès au dossier demande un clic : un bouton le propose.
-->
<script lang="ts">
  import { Folder, Loader2 } from '#lib/components/icons.js';
  import { backupErrorText } from '#lib/backup-errors.js';
  import { m } from '#lib/paraglide/messages.js';
  import { folderBackup, runFolderBackup, FolderAccessError } from '#lib/stores/folder-backup.svelte.js';
  import { ui } from '#lib/stores/index.js';
  import { ArchiveError } from '#lib/utils/backup-archive.js';
  import { folderBackupSupported, folderPermission } from '#lib/utils/backup-folder.js';
  import { folderBackupDue, readFolderSettings } from '#lib/utils/backup-folder-settings.js';

  let { siteId, siteSlug, base }: { siteId: string; siteSlug: string; base: string } = $props();

  /** Copie due, mais le navigateur attend un clic pour rouvrir le dossier. */
  let waiting = $state(false);

  async function run(ask: boolean) {
    waiting = false;
    try {
      const result = await runFolderBackup(base, siteId, siteSlug, ask);
      if (result) ui.success(m.bk_folder_done({ count: result.downloaded }));
    } catch (cause) {
      if (cause instanceof FolderAccessError) {
        if (ask) ui.error(m.bk_folder_access());
        return;
      }
      ui.error(cause instanceof ArchiveError ? backupErrorText(cause.message) : m.bk_err_internal({ detail: cause instanceof Error ? cause.message : String(cause) }));
    }
  }

  $effect(() => {
    if (!folderBackupSupported() || !siteId) return;
    let cancelled = false;
    void (async () => {
      const settings = await readFolderSettings(siteId);
      if (cancelled || !settings || !folderBackupDue(settings, new Date())) return;
      if ((await folderPermission(settings.folder, false)) === 'granted') await run(false);
      else if (!cancelled) waiting = true;
    })();
    return () => {
      cancelled = true;
    };
  });
</script>

{#if folderBackup.running && folderBackup.progress}
  <div class="folder-pill" role="status">
    <Loader2 size={16} class="folder-spin" />
    <span>{m.bk_folder_running(folderBackup.progress)}</span>
  </div>
{:else if waiting}
  <div class="folder-pill">
    <Folder size={16} />
    <span>{m.bk_folder_waiting()}</span>
    <button type="button" class="btn btn-secondary btn-small" onclick={() => run(true)}>{m.bk_folder_resume()}</button>
    <button type="button" class="btn btn-ghost btn-small" onclick={() => (waiting = false)}>{m.bk_folder_later()}</button>
  </div>
{/if}

<style>
  .folder-pill {
    position: fixed;
    left: 16px;
    bottom: 16px;
    z-index: 50;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 10px;
    max-width: min(440px, calc(100vw - 32px));
    padding: 10px 14px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    background: var(--color-bg-primary);
    box-shadow: var(--shadow-md);
    font-size: 13px;
    color: var(--color-text-primary);
  }

  .btn-small {
    min-height: 32px;
    padding: 0 12px;
    font-size: 13px;
  }

  :global(.folder-spin) {
    animation: folder-spin 0.9s linear infinite;
  }

  @keyframes folder-spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    :global(.folder-spin) {
      animation: none;
    }
  }
</style>
