<!--
  LIGHTFRAME - App Topbar
  Top bar for the admin panel with breadcrumb and actions
-->
<script lang="ts">
  import {
    Search,
    HelpCircle,
    Bell,
    ChevronDown,
    Plus,
    ExternalLink,
    FileText,
    Edit,
    Image,
    Sparkles,
    Moon,
    Sun,
    Download,
    Loader2,
  } from '#lib/components/icons.js';
  import { getContext } from 'svelte';
  import { page, updated } from '$app/state';
  import { ui } from '#lib/stores/ui.svelte.js';
  import { m } from '#lib/paraglide/messages.js';
  import { hasAvailableAdminUpdate, needsManualUpdateAttention } from '#lib/utils/manual-update.js';
  import { EXTENSION_SHELL_CONTEXT } from './extension-shell.js';

  let {
    title = '',
    description = '',
    siteId = '',
    siteSlug = '',
    monoSite = false
  }: {
    title?: string;
    description?: string;
    siteId?: string;
    siteSlug?: string;
    monoSite?: boolean;
  } = $props();

  let newMenuOpen = $state(false);
  let newMenuRoot: HTMLDivElement | null = $state(null);

  let basePath = $derived(monoSite ? '/admin' : siteId ? `/app/sites/${siteId}` : '');
  let showSiteActions = $derived(Boolean(siteId) || monoSite);
  /** Posé par la mise en page du site : le rappel reste visible sur tous les écrans de l'admin. */
  let staging = $derived(page.data.siteStaging === true);
  let viewSiteHref = $derived(
    monoSite ? '/' : siteSlug ? `/sites/${encodeURIComponent(siteSlug)}` : ''
  );

  function toggleNewMenu(e: MouseEvent) {
    e.stopPropagation();
    newMenuOpen = !newMenuOpen;
  }

  function closeNewMenu() {
    newMenuOpen = false;
  }

  $effect(() => {
    if (!newMenuOpen) return;
    function onDocClick(e: MouseEvent) {
      const t = e.target;
      if (t instanceof Node && newMenuRoot?.contains(t)) return;
      newMenuOpen = false;
    }
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  });
  const isInExtensionShell = getContext<(() => boolean) | undefined>(EXTENSION_SHELL_CONTEXT);
  let hideForExtensionShell = $derived(isInExtensionShell?.() === true);
  let updateSummary = $derived(ui.adminUpdateSummary);
  let showManualUpdate = $derived(showSiteActions && hasAvailableAdminUpdate(updateSummary));
  let manualAttention = $derived(needsManualUpdateAttention(updateSummary));
  let updateRunning = $derived(Boolean(updateSummary?.activeRun));
  let updateAriaLabel = $derived(
    updateRunning
      ? m.top_manual_update_running()
      : m.top_manual_update_available({ version: updateSummary?.latest?.version ?? '' })
  );
</script>

{#if !hideForExtensionShell}
<header class="topbar">
  <div class="topbar-left">
    <div class="topbar-info">
      <h1 class="topbar-title">{title}</h1>
      {#if description}
        <p class="topbar-description">{description}</p>
      {/if}
    </div>
  </div>

  <div class="topbar-right">
    {#if showSiteActions}
      <div class="new-menu-wrap" bind:this={newMenuRoot}>
        <button
          type="button"
          class="new-menu-trigger"
          class:open={newMenuOpen}
          onclick={toggleNewMenu}
          aria-expanded={newMenuOpen}
          aria-haspopup="true"
        >
          <Plus size={16} weight="bold" />
          <span>{m.top_new()}</span>
          <span class="new-chevron" aria-hidden="true">
            <ChevronDown size={16} />
          </span>
        </button>
        {#if newMenuOpen}
          <div class="new-menu-panel" role="menu">
            <a
              href="{basePath}/blog"
              class="new-menu-item"
              role="menuitem"
              data-sveltekit-preload-data="hover"
              onclick={closeNewMenu}
            >
              <Edit size={18} weight="duotone" />
              {m.top_new_post()}
            </a>
            <a
              href="{basePath}/pages"
              class="new-menu-item"
              role="menuitem"
              data-sveltekit-preload-data="hover"
              onclick={closeNewMenu}
            >
              <FileText size={18} weight="duotone" />
              {m.top_new_page()}
            </a>
            <a
              href="{basePath}/media"
              class="new-menu-item"
              role="menuitem"
              data-sveltekit-preload-data="hover"
              onclick={closeNewMenu}
            >
              <Image size={18} weight="duotone" />
              {m.top_upload_media()}
            </a>
          </div>
        {/if}
      </div>

      {#if staging}
        <a href="{basePath}/settings#status-title" class="staging-badge" title={m.top_staging_title()}>
          {m.top_staging_badge()}
        </a>
      {/if}

      {#if siteSlug}
        <a
          href={viewSiteHref}
          target="_blank"
          rel="noopener noreferrer"
          class="view-site-btn"
          title={m.top_view_site_title()}
          aria-label={m.top_view_site_title()}
        >
          <ExternalLink size={18} />
          <span>{m.top_view_site()}</span>
        </a>
      {/if}
    {/if}

    <!-- Search → opens command palette -->
    <button
      type="button"
      class="search-launcher"
      onclick={() => ui.openCommandPalette()}
      aria-label={m.top_open_palette()}
    >
      <Search size={16} weight="bold" />
      <span class="search-launcher-text">{m.top_search()}</span>
      <kbd class="search-kbd">⌘K</kbd>
    </button>

    <!-- Theme toggle -->
    <button
      type="button"
      class="topbar-btn"
      title={ui.theme === 'dark' ? m.top_light_mode() : m.top_dark_mode()}
      aria-label={m.top_toggle_theme()}
      onclick={() => ui.toggleTheme()}
    >
      {#if ui.theme === 'dark'}
        <Sun size={19} weight="duotone" />
      {:else}
        <Moon size={19} weight="duotone" />
      {/if}
    </button>

    {#if showManualUpdate && updateSummary}
      <button
        type="button"
        class="topbar-update-btn"
        class:is-attention={manualAttention && !updateRunning}
        title={updateAriaLabel}
        aria-label={updateAriaLabel}
        aria-haspopup="dialog"
        onclick={() => ui.openManualUpdate()}
      >
        {#if updateRunning}
          <Loader2 size={16} class="spin" />
        {:else}
          <Download size={16} weight="duotone" />
        {/if}
        {#if updateSummary.latest?.version}
          <span class="topbar-update-version">v{updateSummary.latest.version}</span>
        {/if}
        <span class="topbar-update-dot" aria-hidden="true"></span>
      </button>
    {/if}

    {#if showSiteActions}
      <button
        type="button"
        class="topbar-btn"
        title={m.top_whats_new()}
        aria-label={m.top_whats_new()}
        aria-haspopup="dialog"
        onclick={() => ui.openWhatsNew()}
      >
        <Sparkles size={19} weight="duotone" />
      </button>
    {/if}

    <!-- Nouvelle version installée : la cloche rouvre l'annonce qui propose de recharger. -->
    {#if updated.current}
      <button
        type="button"
        class="topbar-btn"
        title={m.top_update_available()}
        aria-label={m.top_update_available()}
        onclick={() => ui.showUpdatePrompt()}
      >
        <Bell size={19} weight="duotone" />
        <span class="update-dot" aria-hidden="true"></span>
      </button>
    {/if}

    <!-- Help / keyboard shortcuts -->
    <button
      type="button"
      class="topbar-btn"
      title="{m.kbd_title()} (?)"
      aria-label={m.kbd_title()}
      onclick={() => ui.openShortcuts()}
    >
      <HelpCircle size={19} weight="duotone" />
    </button>
  </div>
</header>
{/if}

<style>
  .topbar {
    position: sticky;
    top: 12px;
    z-index: var(--z-sticky);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    margin: 12px 24px 0;
    padding: 12px 12px 12px 24px;
    min-height: 68px;
    background: var(--glass-bg);
    border: 1px solid var(--glass-border);
    border-radius: 24px;
    box-shadow:
      var(--glass-shadow),
      inset 0 1px 0 var(--glass-highlight);
  }

  /* Blur lives on a pseudo-element: backdrop-filter on .topbar itself would trap its position: fixed children. */
  .topbar::before {
    content: '';
    position: absolute;
    inset: 0;
    z-index: -1;
    border-radius: inherit;
    pointer-events: none;
    -webkit-backdrop-filter: blur(var(--glass-blur)) saturate(180%);
    backdrop-filter: blur(var(--glass-blur)) saturate(180%);
  }

  .topbar-left {
    display: flex;
    align-items: center;
    gap: 16px;
  }

  .topbar-info {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .topbar-title {
    font-size: 21px;
    font-weight: 700;
    color: var(--color-text-primary);
    margin: 0;
    letter-spacing: -0.025em;
    line-height: 1.15;
  }

  .topbar-description {
    font-size: 13px;
    line-height: 1.4;
    color: var(--color-text-secondary);
    margin: 0;
  }

  .topbar-right {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .new-menu-wrap {
    position: relative;
  }

  .new-menu-trigger {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 40px;
    padding: 0 14px 0 16px;
    background: var(--color-primary);
    color: var(--color-on-primary);
    border: none;
    border-radius: var(--radius-full);
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    transition:
      transform var(--transition-normal),
      box-shadow var(--transition-normal);
    box-shadow:
      0 1px 2px rgba(0, 0, 0, 0.16),
      0 6px 16px rgba(0, 0, 0, 0.12),
      inset 0 1px 0 rgba(255, 255, 255, 0.14);
  }

  .new-menu-trigger:hover {
    transform: translateY(-1px);
  }

  .new-menu-trigger:active {
    transform: scale(0.97);
  }

  .new-menu-trigger.open {
    box-shadow:
      0 0 0 4px var(--color-primary-100),
      inset 0 1px 0 rgba(255, 255, 255, 0.14);
  }

  .new-chevron {
    display: inline-flex;
    opacity: 0.9;
  }

  .new-menu-panel {
    position: absolute;
    top: calc(100% + 8px);
    left: 0;
    min-width: 230px;
    padding: 6px;
    background: var(--color-bg-solid, #ffffff);
    border: 1px solid var(--color-border-hover);
    border-radius: 20px;
    box-shadow: var(--shadow-lg);
    transform-origin: top left;
    animation: scaleIn 180ms var(--ease-out);
    z-index: 50;
  }

  .new-menu-item {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 14px;
    color: var(--color-text-primary);
    font-size: 14px;
    font-weight: 500;
    text-decoration: none;
    transition: background var(--transition-fast);
  }

  .new-menu-item:hover {
    background: var(--color-bg-tertiary);
  }

  .staging-badge {
    display: inline-flex;
    align-items: center;
    min-height: 28px;
    padding: 4px 10px;
    border-radius: var(--radius-full);
    background: var(--color-warning-bg);
    color: var(--color-warning);
    font-size: 12px;
    font-weight: 600;
    text-decoration: none;
    white-space: nowrap;
  }

  .staging-badge:focus-visible {
    outline: 2px solid var(--color-selection);
    outline-offset: 2px;
  }

  .view-site-btn {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 40px;
    padding: 0 16px;
    border-radius: var(--radius-full);
    border: 1px solid var(--glass-border);
    background: var(--glass-bg-active);
    box-shadow:
      var(--shadow-xs),
      inset 0 1px 0 var(--glass-highlight);
    color: var(--color-text-primary);
    font-size: 14px;
    font-weight: 600;
    white-space: nowrap;
    text-decoration: none;
    transition:
      background-color var(--transition-normal),
      transform var(--transition-normal);
  }

  .view-site-btn:hover {
    color: var(--color-text-primary);
    background: var(--color-bg-elevated);
  }

  .view-site-btn:active {
    transform: scale(0.97);
  }

  .search-launcher {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 40px;
    padding: 0 8px 0 14px;
    background: var(--color-bg-tertiary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-full);
    color: var(--color-text-secondary);
    transition: background-color var(--transition-normal);
    min-width: 220px;
    cursor: pointer;
    font: inherit;
  }

  .search-launcher:hover {
    background: var(--color-primary-100);
  }

  .search-launcher-text {
    flex: 1;
    text-align: left;
    font-size: 14px;
  }

  .search-kbd {
    font-size: 11px;
    font-weight: 600;
    color: var(--color-text-secondary);
    background: var(--color-bg-elevated);
    border: none;
    border-radius: var(--radius-full);
    padding: 3px 8px;
    box-shadow: var(--shadow-xs);
    font-family: var(--font-sans);
  }

  .topbar-btn {
    position: relative;
    width: 40px;
    height: 40px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--glass-bg-active);
    border: 1px solid var(--glass-border);
    border-radius: var(--radius-full);
    box-shadow:
      var(--shadow-xs),
      inset 0 1px 0 var(--glass-highlight);
    color: var(--color-text-primary);
    cursor: pointer;
    transition:
      background-color var(--transition-normal),
      transform var(--transition-normal);
  }

  .update-dot {
    position: absolute;
    top: 8px;
    right: 9px;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--color-primary);
    box-shadow: 0 0 0 2px var(--color-bg-primary);
  }

  .topbar-update-btn {
    position: relative;
    height: 40px;
    padding: 0 13px;
    display: inline-flex;
    align-items: center;
    gap: 7px;
    background: var(--glass-bg-active);
    border: 1px solid var(--glass-border);
    border-radius: var(--radius-full);
    box-shadow:
      var(--shadow-xs),
      inset 0 1px 0 var(--glass-highlight);
    color: var(--color-text-primary);
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
    transition:
      background-color var(--transition-normal),
      border-color var(--transition-normal),
      transform var(--transition-normal);
  }

  .topbar-update-btn:hover {
    background: var(--color-bg-elevated);
  }

  .topbar-update-btn:active {
    transform: scale(0.96);
  }

  .topbar-update-btn.is-attention {
    border-color: color-mix(in srgb, var(--color-warning, #f59e0b) 45%, var(--glass-border));
    background: color-mix(in srgb, var(--color-warning, #f59e0b) 12%, var(--glass-bg-active));
  }

  .topbar-update-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--color-primary);
    flex-shrink: 0;
  }

  .topbar-update-btn.is-attention .topbar-update-dot {
    background: var(--color-warning, #f59e0b);
  }

  .topbar-update-btn :global(.spin) {
    animation: topbarSpin 0.9s linear infinite;
  }

  @keyframes topbarSpin {
    from {
      transform: rotate(0deg);
    }
    to {
      transform: rotate(360deg);
    }
  }

  .topbar-btn:hover {
    background: var(--color-bg-elevated);
  }

  .topbar-btn:active {
    transform: scale(0.94);
  }

  /* Fenêtre étroite : les actions passent sous le titre au lieu de l'écraser. */
  @media (max-width: 1100px) {
    .topbar {
      flex-wrap: wrap;
      row-gap: 10px;
    }

    .topbar-left {
      flex: 1 1 260px;
      min-width: 0;
    }

    .topbar-info {
      min-width: 0;
    }

    .topbar-right {
      flex-wrap: wrap;
    }

    /* La recherche cède sa largeur avant que les boutons ne passent à la ligne. */
    .search-launcher {
      flex: 1 1 120px;
      min-width: 0;
    }
  }

  @media (max-width: 768px) {
    .topbar {
      flex-wrap: wrap;
      gap: 12px;
      position: relative;
      top: auto;
      margin: 8px 12px 0;
      padding: 12px 12px 12px 16px;
      min-height: 0;
      border-radius: 20px;
    }

    .topbar-left,
    .topbar-info {
      min-width: 0;
    }

    .topbar-title {
      font-size: 18px;
    }

    .topbar-description {
      font-size: 13px;
    }

    .topbar-right {
      flex-wrap: wrap;
      gap: 4px;
    }

    .search-launcher {
      flex: none;
      min-width: 0;
      width: 40px;
      height: 40px;
      justify-content: center;
      padding: 0;
    }

    .search-launcher-text,
    .search-kbd,
    .view-site-btn span,
    .topbar-update-version {
      display: none;
    }

    .topbar-update-btn {
      width: 40px;
      padding: 0;
      justify-content: center;
    }

    .topbar-update-dot {
      position: absolute;
      top: 8px;
      right: 8px;
    }

    .view-site-btn {
      padding: 10px;
    }
  }
</style>
