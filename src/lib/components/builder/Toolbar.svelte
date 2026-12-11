<!--
  LIGHTFRAME - Toolbar Component
  Top toolbar with actions and device preview - Light Theme
-->
<script lang="ts">
  import type { Device } from '#lib/types/index.js';
  import { DEVICE_WIDTHS } from '#lib/types/index.js';
  import { ArrowLeft, PanelLeft, ChevronRight, Check, Circle, Loader2, Undo2, Redo2, Monitor, Tablet, Smartphone, Settings, Eye, PenSquare, ExternalLink, Upload, Save, WifiOff, TriangleAlert } from '#lib/components/icons.js';
  import type { Snippet } from 'svelte';
  import type { SaveState } from '#lib/collab/sync.svelte.js';
  import { m } from '#lib/paraglide/messages.js';

  let {
    siteName = m.ed_default_site(),
    pageTitle = m.common_untitled(),
    pageSwitcher,
    backHref = '/app',
    viewSiteHref = null,
    leftPanelOpen = true,
    rightPanelOpen = true,
    ontoggleLeft,
    ontoggleRight,
    isSaving = false,
    hasUnsavedChanges = false,
    saveState = null,
    canSave = false,
    canPublish = true,
    presence,
    device = 'desktop',
    isPreviewing = false,
    canUndo = false,
    canRedo = false,
    onsave,
    onundo,
    onredo,
    ondeviceChange,
    onpreview,
    onpublish,
    onsettings
  }: {
    siteName?: string;
    pageTitle?: string;
    /** Sélecteur cliquable remplaçant le titre statique de la page dans le fil d'Ariane. */
    pageSwitcher?: Snippet;
    backHref?: string;
    /** Adresse publique du site (ou de la page publiée) à ouvrir dans un nouvel onglet sans barre d'édition. */
    viewSiteHref?: string | null;
    /** Colonnes des blocs (gauche) et des réglages (droite) : affichées ou rabattues. */
    leftPanelOpen?: boolean;
    rightPanelOpen?: boolean;
    ontoggleLeft?: () => void;
    ontoggleRight?: () => void;
    isSaving?: boolean;
    hasUnsavedChanges?: boolean;
    /** État de la synchronisation avec le serveur ; null quand rien n'est branché (page de démonstration). */
    saveState?: SaveState | null;
    canSave?: boolean;
    /** Faux hors ligne ou en conflit : la publication attend. */
    canPublish?: boolean;
    /** Personnes présentes dans la page. */
    presence?: Snippet;
    device?: Device;
    isPreviewing?: boolean;
    canUndo?: boolean;
    canRedo?: boolean;
    onsave?: () => void;
    onundo?: () => void;
    onredo?: () => void;
    ondeviceChange?: (device: Device) => void;
    onpreview?: () => void;
    onpublish?: () => void;
    onsettings?: () => void;
  } = $props();

  /** Sans synchronisation, l'état vient de l'éditeur seul. */
  let status = $derived<SaveState | 'unsaved'>(
    saveState ?? (isSaving ? 'saving' : hasUnsavedChanges ? 'unsaved' : 'saved')
  );
  let busy = $derived(isSaving || status === 'saving');

  let saveStatus = $derived.by(() => {
    switch (status) {
      case 'saving':
        return m.ed_state_saving();
      case 'offline':
        return m.ed_state_offline();
      case 'conflict':
        return m.ed_state_conflict();
      case 'error':
        return m.ed_state_error();
      case 'unsaved':
        return m.ed_state_unsaved();
      case 'saved':
        return m.ed_state_saved();
    }
  });
</script>

<header class="toolbar">
  <!-- Left Section: Back & Page Info -->
  <div class="toolbar-left">
    <a href={backHref} class="back-btn" title={m.ed_back()} aria-label={m.ed_back()}>
      <ArrowLeft size={18} />
    </a>

    {#if !isPreviewing}
      <button
        type="button"
        class="icon-btn panel-toggle"
        class:active={leftPanelOpen}
        onclick={ontoggleLeft}
        title={m.ed_toggle_left()}
        aria-label={m.ed_toggle_left()}
        aria-pressed={leftPanelOpen}
      >
        <PanelLeft size={18} />
      </button>
    {/if}
    
    <div class="page-info">
      <span class="site-name">{siteName}</span>
      <ChevronRight size={14} class="separator" />
      {#if pageSwitcher}
        {@render pageSwitcher()}
      {:else}
        <span class="page-name">{pageTitle}</span>
      {/if}
    </div>

    <div
      class="save-status"
      class:unsaved={status === 'unsaved' || status === 'offline'}
      class:saving={busy}
      class:failed={status === 'conflict' || status === 'error'}
      role="status"
      title={status === 'offline' ? m.ed_offline_help() : undefined}
    >
      {#if busy}
        <Loader2 size={14} class="spin" />
      {:else if status === 'offline'}
        <WifiOff size={14} />
      {:else if status === 'conflict' || status === 'error'}
        <TriangleAlert size={14} />
      {:else if status === 'unsaved'}
        <Circle size={8} />
      {:else}
        <Check size={14} />
      {/if}
      <span>{saveStatus}</span>
    </div>
  </div>

  <!-- Center Section: History & Device -->
  <div class="toolbar-center">
    <!-- Undo/Redo -->
    <div class="btn-group">
      <button
        class="icon-btn"
        onclick={onundo}
        disabled={!canUndo}
        title={m.ed_undo()}
      >
        <Undo2 size={18} />
      </button>
      <button
        class="icon-btn"
        onclick={onredo}
        disabled={!canRedo}
        title={m.ed_redo()}
      >
        <Redo2 size={18} />
      </button>
    </div>

    <!-- Device Toggle -->
    <div class="device-toggle">
      <button
        class="device-btn"
        class:active={device === 'desktop'}
        onclick={() => ondeviceChange?.('desktop')}
        title={m.ed_device_width({ device: m.ed_device_desktop(), width: DEVICE_WIDTHS.desktop })}
      >
        <Monitor size={18} />
      </button>
      <button
        class="device-btn"
        class:active={device === 'tablet'}
        onclick={() => ondeviceChange?.('tablet')}
        title={m.ed_device_width({ device: m.ed_device_tablet(), width: DEVICE_WIDTHS.tablet })}
      >
        <Tablet size={18} />
      </button>
      <button
        class="device-btn"
        class:active={device === 'mobile'}
        onclick={() => ondeviceChange?.('mobile')}
        title={m.ed_device_width({ device: m.ed_device_mobile(), width: DEVICE_WIDTHS.mobile })}
      >
        <Smartphone size={18} />
      </button>
    </div>
  </div>

  <!-- Right Section: Actions -->
  <div class="toolbar-right">
    {@render presence?.()}

    {#if !isPreviewing}
      <button
        type="button"
        class="icon-btn panel-toggle mirrored"
        class:active={rightPanelOpen}
        onclick={ontoggleRight}
        title={m.ed_toggle_right()}
        aria-label={m.ed_toggle_right()}
        aria-pressed={rightPanelOpen}
      >
        <PanelLeft size={18} />
      </button>
    {/if}

    <button
      class="icon-btn settings-btn"
      onclick={onsettings}
      title={m.ed_page_settings()}
    >
      <Settings size={18} />
    </button>

    {#if viewSiteHref}
      <a
        href={viewSiteHref}
        target="_blank"
        rel="noopener noreferrer"
        class="preview-btn view-site-btn"
        title={m.top_view_site_title()}
        aria-label={m.top_view_site()}
      >
        <ExternalLink size={16} />
        <span>{m.top_view_site()}</span>
      </a>
    {/if}

    <button
      class="preview-btn toggle-preview"
      class:active={isPreviewing}
      onclick={onpreview}
    >
      {#if isPreviewing}
        <PenSquare size={16} />
        <span>{m.common_edit()}</span>
      {:else}
        <Eye size={16} />
        <span>{m.common_preview()}</span>
      {/if}
    </button>

    {#if canSave}
      <button class="preview-btn save-btn" onclick={onsave} disabled={isSaving} title="Cmd+S" aria-label={m.common_save()}>
        <Save size={16} />
        <span>{m.common_save()}</span>
      </button>
    {/if}

    <button
      class="publish-btn"
      onclick={onpublish}
      aria-label={m.pub_confirm_action()}
      disabled={!canPublish || isSaving}
      title={status === 'offline' ? m.ed_err_offline() : status === 'conflict' ? m.ed_err_conflict_first() : undefined}
    >
      <Upload size={16} />
      <span>{m.pub_confirm_action()}</span>
    </button>
  </div>
</header>

<style>
  .toolbar {
    position: relative;
    z-index: 90;
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 56px;
    padding: 0 16px;
    background: var(--panel-bg);
    backdrop-filter: blur(var(--glass-blur));
    border-bottom: 1px solid var(--panel-border);
  }

  .toolbar-left,
  .toolbar-center,
  .toolbar-right {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .toolbar-left {
    flex: 1;
  }

  .toolbar-right {
    flex: 1;
    justify-content: flex-end;
  }

  /* Back Button */
  .back-btn {
    width: 36px;
    height: 36px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    color: var(--color-text-secondary);
    text-decoration: none;
    transition: all var(--transition-fast);
    box-shadow: var(--shadow-xs);
  }

  .back-btn:hover {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
    box-shadow: var(--shadow-sm);
  }

  /* Page Info */
  .page-info {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 14px;
  }

  .site-name {
    color: var(--color-text-muted);
  }

  .page-info :global(.separator) {
    color: var(--color-text-muted);
  }

  .page-name {
    color: var(--color-text-primary);
    font-weight: 500;
  }

  /* Save Status */
  .save-status {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    background: var(--color-success-bg);
    border-radius: var(--radius-md);
    font-size: 12px;
    color: var(--color-success);
  }

  .save-status.unsaved {
    background: var(--color-warning-bg);
    color: var(--color-warning);
  }

  .save-status.saving {
    background: var(--color-primary-50);
    color: var(--color-primary);
  }

  .save-status.failed {
    background: var(--color-error-bg);
    color: var(--color-error);
  }

  .save-status :global(.spin) {
    animation: spin 1s linear infinite;
  }

  @keyframes spin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }

  /* Button Group */
  .btn-group {
    display: flex;
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    overflow: hidden;
    box-shadow: var(--shadow-xs);
  }

  .btn-group .icon-btn {
    border-radius: 0;
    border: none;
    box-shadow: none;
  }

  .btn-group .icon-btn:not(:last-child) {
    border-right: 1px solid var(--color-border);
  }

  /* Icon Button */
  /* La même icône sert aux deux colonnes : retournée pour celle de droite. */
  .panel-toggle.mirrored :global(svg) {
    transform: scaleX(-1);
  }

  .panel-toggle.active {
    color: var(--color-text-primary);
    background: var(--color-bg-tertiary);
  }

  .icon-btn {
    width: 36px;
    height: 36px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    color: var(--color-text-secondary);
    cursor: pointer;
    transition: all var(--transition-fast);
    box-shadow: var(--shadow-xs);
  }

  .icon-btn:hover:not(:disabled) {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .icon-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  /* Device Toggle */
  .device-toggle {
    display: flex;
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    padding: 3px;
    box-shadow: var(--shadow-xs);
  }

  .device-btn {
    width: 34px;
    height: 30px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: transparent;
    border: none;
    border-radius: var(--radius-sm);
    color: var(--color-text-muted);
    cursor: pointer;
    transition: all var(--transition-fast);
  }

  .device-btn:hover {
    color: var(--color-text-secondary);
  }

  .device-btn.active {
    background: var(--color-primary);
    color: var(--color-on-primary);
    box-shadow: 0 1px 3px color-mix(in srgb, var(--color-primary) 30%, transparent);
  }

  /* Preview Button */
  .preview-btn {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 8px 14px;
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    color: var(--color-text-secondary);
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    transition: all var(--transition-fast);
    box-shadow: var(--shadow-xs);
  }

  .preview-btn:hover {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .preview-btn.active {
    background: var(--color-primary);
    border-color: var(--color-primary);
    color: var(--color-on-primary);
  }

  .view-site-btn {
    text-decoration: none;
    white-space: nowrap;
  }

  /* Publish Button */
  .publish-btn {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 8px 16px;
    background: linear-gradient(135deg, var(--color-primary) 0%, var(--color-primary-dark) 100%);
    border: none;
    border-radius: var(--radius-md);
    color: var(--color-on-primary);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition: all var(--transition-fast);
    box-shadow: 0 2px 8px color-mix(in srgb, var(--color-primary) 25%, transparent);
  }

  .publish-btn:hover:not(:disabled) {
    transform: translateY(-1px);
    box-shadow: 0 4px 12px color-mix(in srgb, var(--color-primary) 35%, transparent);
  }

  .publish-btn:disabled,
  .preview-btn:disabled {
    opacity: 0.55;
    cursor: default;
  }

  /* Téléphone : l'essentiel seulement ; aperçu et réglages passent dans la barre du bas. */
  @media (max-width: 767px) {
    .toolbar {
      gap: 6px;
      padding: 0 8px;
    }

    /* Sur téléphone, les colonnes sont des panneaux ouverts par la barre du bas : ces boutons n'y servent pas. */
    .panel-toggle {
      display: none;
    }

    .site-name,
    .page-info :global(.separator),
    .device-toggle,
    .settings-btn,
    .toggle-preview {
      display: none;
    }

    .page-name {
      display: block;
      max-width: 30vw;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .save-status span,
    .view-site-btn span,
    .save-btn span,
    .publish-btn span {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }

    .view-site-btn,
    .save-btn,
    .publish-btn {
      padding: 8px 10px;
    }
  }
</style>
