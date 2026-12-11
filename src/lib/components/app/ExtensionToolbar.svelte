<!--
  LIGHTFRAME - Extension Toolbar
  Full-screen top bar for satellite and built-in extensions, matching the Website Builder toolbar.
-->
<script lang="ts">
  import { getContext, type Snippet } from 'svelte';
  import { ArrowLeft, ChevronRight, Download, Loader2, Search, Sparkles } from '#lib/components/icons.js';
  import { ui } from '#lib/stores/ui.svelte.js';
  import { m } from '#lib/paraglide/messages.js';
  import { hasAvailableAdminUpdate, needsManualUpdateAttention } from '#lib/utils/manual-update.js';
  import {
    EXTENSION_AI_DRAWER_CONTEXT,
    resolveActiveExtensionTab,
    type ExtensionAiDrawerControl,
    type ExtensionToolbarTab
  } from './extension-shell.js';

  let {
    backHref,
    siteName,
    title,
    basePath = '',
    tabs = [],
    currentRelPath = '',
    staging = false,
    actions
  }: {
    backHref: string;
    siteName: string;
    title: string;
    basePath?: string;
    tabs?: readonly ExtensionToolbarTab[];
    currentRelPath?: string;
    staging?: boolean;
    actions?: Snippet;
  } = $props();

  const aiDrawer = getContext<ExtensionAiDrawerControl | undefined>(EXTENSION_AI_DRAWER_CONTEXT);
  let activeTabPath = $derived(resolveActiveExtensionTab(tabs, currentRelPath));
  let aiOpen = $derived(aiDrawer?.isOpen() === true);
  let updateSummary = $derived(ui.adminUpdateSummary);
  let showManualUpdate = $derived(hasAvailableAdminUpdate(updateSummary));
  let manualAttention = $derived(needsManualUpdateAttention(updateSummary));
  let updateRunning = $derived(Boolean(updateSummary?.activeRun));
  let updateAriaLabel = $derived(
    updateRunning
      ? m.top_manual_update_running()
      : m.top_manual_update_available({ version: updateSummary?.latest?.version ?? '' })
  );
</script>

<header class="ext-toolbar">
  <div class="ext-toolbar-left">
    <a href={backHref} class="back-btn" title={m.ed_back()} aria-label={m.ed_back()}>
      <ArrowLeft size={18} />
    </a>

    <div class="page-info">
      <span class="site-name">{siteName}</span>
      <ChevronRight size={14} class="separator" />
      <span class="page-name">{title}</span>
    </div>
  </div>

  {#if tabs.length > 1}
    <nav class="ext-toolbar-center" aria-label={title}>
      <div class="tab-group">
        {#each tabs as tab (tab.path)}
          <a
            href="{basePath}{tab.path}"
            class="tab-link"
            class:active={activeTabPath === tab.path}
            aria-current={activeTabPath === tab.path ? 'page' : undefined}
            data-sveltekit-preload-data="hover"
          >
            {tab.label}
          </a>
        {/each}
      </div>
    </nav>
  {/if}

  <div class="ext-toolbar-right">
    {#if staging && basePath}
      <a href="{basePath}/settings#status-title" class="staging-badge" title={m.top_staging_title()}>
        {m.top_staging_badge()}
      </a>
    {/if}

    {#if showManualUpdate && updateSummary}
      <button
        type="button"
        class="update-pill-btn"
        class:is-attention={manualAttention && !updateRunning}
        title={updateAriaLabel}
        aria-label={updateAriaLabel}
        aria-haspopup="dialog"
        onclick={() => ui.openManualUpdate()}
      >
        {#if updateRunning}
          <Loader2 size={14} class="spin" />
        {:else}
          <Download size={14} weight="duotone" />
        {/if}
        {#if updateSummary.latest?.version}
          <span class="update-pill-version">v{updateSummary.latest.version}</span>
        {/if}
        <span class="update-pill-dot" aria-hidden="true"></span>
      </button>
    {/if}

    {#if actions}
      {@render actions()}
    {/if}

    {#if aiDrawer}
      <button
        type="button"
        class="ai-toggle-btn"
        class:active={aiOpen}
        onclick={() => aiDrawer.toggle()}
        aria-expanded={aiOpen}
        aria-label={m.extai_panel_title()}
        title={m.extai_panel_title()}
      >
        <Sparkles size={15} />
        <span>{m.extai_toggle_btn()}</span>
      </button>
    {/if}

    <button
      type="button"
      class="palette-btn"
      onclick={() => ui.openCommandPalette()}
      aria-label={m.top_open_palette()}
      title={m.top_open_palette()}
    >
      <Search size={15} weight="bold" />
      <kbd class="palette-kbd">⌘K</kbd>
    </button>
  </div>
</header>

<style>
  .ext-toolbar {
    position: sticky;
    top: 0;
    z-index: 90;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    height: 56px;
    padding: 0 16px;
    background: var(--panel-bg);
    -webkit-backdrop-filter: blur(var(--glass-blur));
    backdrop-filter: blur(var(--glass-blur));
    border-bottom: 1px solid var(--panel-border);
    flex-shrink: 0;
  }

  .ext-toolbar-left,
  .ext-toolbar-center,
  .ext-toolbar-right {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
  }

  .ext-toolbar-left {
    flex: 1;
  }

  .ext-toolbar-center {
    flex: 0 1 auto;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .ext-toolbar-center::-webkit-scrollbar {
    display: none;
  }

  .ext-toolbar-right {
    flex: 1;
    justify-content: flex-end;
    gap: 8px;
  }

  .back-btn {
    width: 36px;
    height: 36px;
    flex-shrink: 0;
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

  .back-btn:focus-visible,
  .tab-link:focus-visible,
  .ai-toggle-btn:focus-visible,
  .palette-btn:focus-visible,
  .staging-badge:focus-visible {
    outline: 2px solid var(--color-primary);
    outline-offset: 2px;
  }

  .page-info {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    font-size: 14px;
  }

  .site-name {
    color: var(--color-text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .page-info :global(.separator) {
    color: var(--color-text-muted);
    flex-shrink: 0;
  }

  .page-name {
    color: var(--color-text-primary);
    font-weight: 500;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .tab-group {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 3px;
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-xs);
  }

  .tab-link {
    display: inline-flex;
    align-items: center;
    height: 28px;
    padding: 0 11px;
    border-radius: calc(var(--radius-md) - 2px);
    color: var(--color-text-secondary);
    font-size: 13px;
    font-weight: 500;
    text-decoration: none;
    white-space: nowrap;
    transition: background-color var(--transition-fast), color var(--transition-fast);
  }

  .tab-link:hover {
    color: var(--color-text-primary);
    background: var(--color-bg-secondary);
  }

  .tab-link.active {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
    font-weight: 600;
  }

  .staging-badge {
    display: inline-flex;
    align-items: center;
    height: 28px;
    padding: 0 10px;
    border-radius: var(--radius-full);
    background: var(--color-warning-bg);
    color: var(--color-warning);
    font-size: 12px;
    font-weight: 600;
    text-decoration: none;
    white-space: nowrap;
  }

  .update-pill-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 36px;
    padding: 0 10px;
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    color: var(--color-text-primary);
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
    box-shadow: var(--shadow-xs);
    transition: all var(--transition-fast);
  }

  .update-pill-btn:hover {
    background: var(--color-bg-tertiary);
    box-shadow: var(--shadow-sm);
  }

  .update-pill-btn.is-attention {
    border-color: color-mix(in srgb, var(--color-warning, #f59e0b) 45%, var(--color-border));
    background: color-mix(in srgb, var(--color-warning, #f59e0b) 10%, var(--color-bg-primary));
  }

  .update-pill-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--color-primary);
    flex-shrink: 0;
  }

  .update-pill-btn.is-attention .update-pill-dot {
    background: var(--color-warning, #f59e0b);
  }

  .update-pill-btn :global(.spin) {
    animation: extToolbarSpin 0.9s linear infinite;
  }

  @keyframes extToolbarSpin {
    from {
      transform: rotate(0deg);
    }
    to {
      transform: rotate(360deg);
    }
  }

  .ai-toggle-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 36px;
    padding: 0 12px;
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    color: var(--color-text-secondary);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    box-shadow: var(--shadow-xs);
    transition: all var(--transition-fast);
  }

  .ai-toggle-btn:hover {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
    box-shadow: var(--shadow-sm);
  }

  .ai-toggle-btn.active {
    background: var(--color-primary);
    border-color: var(--color-primary);
    color: var(--color-on-primary, #fff);
  }

  .palette-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 36px;
    padding: 0 10px;
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    color: var(--color-text-secondary);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    box-shadow: var(--shadow-xs);
    transition: all var(--transition-fast);
  }

  .palette-btn:hover {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
    box-shadow: var(--shadow-sm);
  }

  .palette-kbd {
    font-family: inherit;
    font-size: 11px;
    font-weight: 600;
    color: var(--color-text-muted);
  }

  @media (max-width: 768px) {
    .ext-toolbar {
      padding: 0 12px;
      gap: 8px;
    }

    .site-name,
    .page-info :global(.separator),
    .palette-kbd,
    .update-pill-version {
      display: none;
    }

    .ext-toolbar-left,
    .ext-toolbar-right {
      flex: 0 1 auto;
    }
  }
</style>
