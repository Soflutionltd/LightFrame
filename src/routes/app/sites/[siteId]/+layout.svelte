<!--
  LIGHTFRAME - Site Admin Layout
  WordPress-style layout with sidebar for dashboard/core CMS screens,
  and Website Builder-style full-screen shell (no left sidebar) for extensions.
-->
<script lang="ts">
  import { setContext, type Snippet } from 'svelte';
  import { afterNavigate } from '$app/navigation';
  import { page } from '$app/state';
  import {
    AppSidebar,
    ExtensionToolbar,
    FolderBackupRunner,
    KeyboardShortcuts,
    ManualUpdateModal,
    PresenceDock,
    WhatsNew
  } from '#lib/components/app/index.js';
  import { ui } from '#lib/stores/ui.svelte.js';
  import {
    EXTENSION_AI_DRAWER_CONTEXT,
    EXTENSION_SHELL_CONTEXT,
    type ExtensionAiDrawerControl,
    type ExtensionToolbarTab
  } from '#lib/components/app/extension-shell.js';
  import ExtensionAiBar from '#lib/components/ai/ExtensionAiBar.svelte';
  import { extensionForAdminPath, getExtensionManifest } from '#lib/extensions/index.js';
  import { extensionAdmin } from '#lib/extensions/admin.js';
  import { activeLinkedScreens, findLinkedScreenBySlug } from '#lib/extensions/linked-screens.js';
  import { Menu } from '#lib/components/icons.js';
  import { m } from '#lib/paraglide/messages.js';
  import type { LayoutData } from './$types';

  let { children, data }: { children: Snippet; data: LayoutData } = $props();

  let siteId = $derived(page.params.siteId);
  let basePath = $derived(data.monoSite ? '/admin' : `/app/sites/${siteId}`);
  let isEditorPage = $derived(page.url.pathname.includes('/editor'));
  let relPath = $derived.by(() => {
    const pathname = page.url.pathname;
    return pathname.startsWith(basePath) ? pathname.slice(basePath.length) || '/' : '';
  });

  /** Contexte d'extension courant (intégrée ou satellite) : déclenche le mode plein écran et la barre IA. */
  let extensionAiContext = $derived.by(() => {
    if (!siteId || isEditorPage) return null;
    if (relPath.startsWith('/extension/')) {
      const slug = decodeURIComponent(relPath.slice('/extension/'.length).split('/', 1)[0] ?? '');
      const screen = findLinkedScreenBySlug(data.linkedScreens, slug);
      if (screen) {
        return { kind: 'satellite' as const, screenPath: screen.path, label: screen.label };
      }
      return null;
    }
    if (relPath === '/screen') {
      const requested = page.url.searchParams.get('path') ?? '';
      const screen = activeLinkedScreens(data.linkedScreens).find((entry) => entry.path === requested);
      if (screen) {
        return { kind: 'satellite' as const, screenPath: screen.path, label: screen.label };
      }
      return null;
    }
    const builtinId = extensionForAdminPath(data.extensions, relPath);
    if (builtinId) {
      return {
        kind: 'builtin' as const,
        extensionId: builtinId,
        label: getExtensionManifest(builtinId).name
      };
    }
    return null;
  });

  let isExtensionFullscreen = $derived(extensionAiContext !== null);
  let isBuiltinExtension = $derived(extensionAiContext?.kind === 'builtin');

  let builtinExtensionTabs = $derived.by((): ExtensionToolbarTab[] => {
    if (extensionAiContext?.kind !== 'builtin') return [];
    return extensionAdmin([extensionAiContext.extensionId]).nav.flatMap((section) =>
      section.children.map((child) => ({
        label: child.label,
        path: child.path,
        active: child.active
      }))
    );
  });

  let aiDrawerOpen = $state(false);

  setContext(EXTENSION_SHELL_CONTEXT, () => isBuiltinExtension);
  setContext<ExtensionAiDrawerControl>(EXTENSION_AI_DRAWER_CONTEXT, {
    isOpen: () => aiDrawerOpen,
    toggle: () => (aiDrawerOpen = !aiDrawerOpen)
  });

  /** En dessous, la colonne se réduit d'elle-même à ses icônes pour laisser la place au contenu. */
  const NARROW_SCREEN = '(max-width: 1100px)';

  // Sidebar state
  let narrowScreen = $state(false);
  /** Choix fait au bouton ; oublié quand la fenêtre change de palier de largeur. */
  let sidebarChoice = $state<boolean | null>(null);
  let sidebarCollapsed = $derived(sidebarChoice ?? narrowScreen);
  let mobileNavOpen = $state(false);

  function toggleSidebar() {
    sidebarChoice = !sidebarCollapsed;
  }

  $effect(() => {
    const query = window.matchMedia(NARROW_SCREEN);
    narrowScreen = query.matches;
    function onChange() {
      narrowScreen = query.matches;
      sidebarChoice = null;
    }
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  });

  $effect(() => {
    let active = true;
    const promise = data.updateSummary;
    if (!promise) {
      ui.setAdminUpdateSummary(null);
      return;
    }
    void promise
      .then((summary) => {
        if (active) ui.setAdminUpdateSummary(summary);
      })
      .catch(() => {
        if (active) ui.setAdminUpdateSummary(null);
      });
    return () => {
      active = false;
    };
  });

  afterNavigate(() => {
    mobileNavOpen = false;
  });
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && (mobileNavOpen = false)} />

{#if siteId && !isEditorPage}
  <PresenceDock
    {siteId}
    basePath={data.monoSite ? '/admin' : `/app/sites/${siteId}`}
    siteRole={data.siteRole}
    linkedPaths={data.linkedScreens.map((screen) => screen.path)}
  />
{/if}

{#if isEditorPage}
  <!-- Editor has its own full-screen layout -->
  {@render children()}
{:else}
  <KeyboardShortcuts {siteId} extensions={data.extensions} />
  <WhatsNew notes={data.releaseNotes} installed={data.installedVersion} installedAt={data.installedAt} unseen={data.whatsNewUnseen} />
  {#if siteId}
    <ManualUpdateModal {siteId} {basePath} />
  {/if}
  {#if data.siteRole === 'owner' && siteId}
    <!-- Seul le propriétaire peut télécharger le site : c'est lui qui garde une copie sur son ordinateur. -->
    <FolderBackupRunner {siteId} siteSlug={data.siteSlug} base={`${data.monoSite ? '/admin' : `/app/sites/${siteId}`}/backups`} />
  {/if}
  {#if isExtensionFullscreen && extensionAiContext}
    <!-- Full-screen extension workspace (Website Builder style + right Cursor-like AI drawer) -->
    <div class="extension-fullscreen lf-ambient">
      <div class="extension-main-pane">
        {#if isBuiltinExtension}
          <ExtensionToolbar
            backHref={basePath}
            siteName={data.siteName}
            title={extensionAiContext.label}
            {basePath}
            tabs={builtinExtensionTabs}
            currentRelPath={relPath}
            staging={data.siteStaging === true}
          />
          <main class="extension-builtin-body">
            {@render children()}
          </main>
        {:else}
          <main class="extension-satellite-body">
            {@render children()}
          </main>
        {/if}
      </div>

      {#if siteId}
        <ExtensionAiBar
          {siteId}
          kind={extensionAiContext.kind}
          extensionId={extensionAiContext.kind === 'builtin' ? extensionAiContext.extensionId : undefined}
          screenPath={extensionAiContext.kind === 'satellite' ? extensionAiContext.screenPath : undefined}
          label={extensionAiContext.label}
          bind:open={aiDrawerOpen}
        />
      {/if}
    </div>
  {:else}
    <!-- Admin panel layout with sidebar (dashboard & core CMS screens) -->
    <div class="admin-layout lf-ambient">
      <AppSidebar
        siteName={data.siteName}
        siteSlug={data.siteSlug}
        monoSite={data.monoSite}
        extensions={data.extensions}
        hiddenExtensions={data.sidebarHiddenExtensions}
        linkedScreens={data.linkedScreens}
        sidebarCollections={data.sidebarCollections}
        siteRole={data.siteRole}
        preferences={data.preferences.sidebar}
        {siteId}
        collapsed={sidebarCollapsed && !mobileNavOpen}
        mobileOpen={mobileNavOpen}
        oncollapse={toggleSidebar}
      />

      {#if mobileNavOpen}
        <button
          type="button"
          class="mobile-backdrop"
          aria-label={m.nav_close_menu()}
          onclick={() => (mobileNavOpen = false)}
        ></button>
      {/if}

      <main class="admin-content">
        <div class="mobile-bar">
          <button
            type="button"
            class="mobile-menu-btn"
            aria-label={m.nav_open_menu()}
            aria-controls="site-admin-sidebar"
            aria-expanded={mobileNavOpen}
            onclick={() => (mobileNavOpen = true)}
          >
            <Menu size={20} aria-hidden="true" />
          </button>
          <span class="mobile-site-name">{data.siteName}</span>
        </div>
        {@render children()}
      </main>
    </div>
  {/if}
{/if}

<style>
  .extension-fullscreen {
    display: flex;
    flex-direction: row;
    height: 100dvh;
    width: 100%;
    overflow: hidden;
  }

  .extension-main-pane {
    flex: 1;
    min-width: 0;
    height: 100%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .extension-builtin-body {
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
  }

  .extension-satellite-body {
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }

  .admin-layout {
    display: flex;
    align-items: flex-start;
    min-height: 100vh;
  }

  .admin-content {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }

  .mobile-bar,
  .mobile-backdrop {
    display: none;
  }

  @media (max-width: 768px) {
    .mobile-bar {
      position: sticky;
      top: 0;
      z-index: var(--z-sticky);
      display: flex;
      align-items: center;
      gap: 12px;
      margin: 8px 12px 0;
      padding: 6px 16px;
      background: var(--glass-bg);
      -webkit-backdrop-filter: blur(var(--glass-blur)) saturate(180%);
      backdrop-filter: blur(var(--glass-blur)) saturate(180%);
      border: 1px solid var(--glass-border);
      border-radius: 20px;
      box-shadow:
        var(--glass-shadow),
        inset 0 1px 0 var(--glass-highlight);
    }

    .mobile-menu-btn {
      width: 40px;
      height: 40px;
      display: flex;
      align-items: center;
      justify-content: center;
      margin-left: -8px;
      background: transparent;
      border: 1px solid transparent;
      border-radius: var(--radius-md);
      color: var(--color-text-secondary);
      cursor: pointer;
      transition: all var(--transition-fast);
    }

    .mobile-menu-btn:hover {
      background: var(--color-bg-tertiary);
      color: var(--color-text-primary);
    }

    .mobile-site-name {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: 15px;
      font-weight: 600;
      color: var(--color-text-primary);
    }

    .mobile-backdrop {
      display: block;
      position: fixed;
      inset: 0;
      z-index: var(--z-modal-backdrop);
      padding: 0;
      border: none;
      background: rgba(0, 0, 0, 0.4);
      cursor: pointer;
    }
  }
</style>
