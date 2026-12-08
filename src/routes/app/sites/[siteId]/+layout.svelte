<!--
  LIGHTFRAME - Site Admin Layout
  WordPress-style layout with sidebar + content area
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { afterNavigate } from '$app/navigation';
  import { page } from '$app/state';
  import { AppSidebar, FolderBackupRunner, KeyboardShortcuts, PresenceDock, WhatsNew } from '#lib/components/app/index.js';
  import ExtensionAiBar from '#lib/components/ai/ExtensionAiBar.svelte';
  import { extensionForAdminPath, getExtensionManifest } from '#lib/extensions/index.js';
  import { activeLinkedScreens } from '#lib/extensions/linked-screens.js';
  import { Menu } from '#lib/components/icons.js';
  import { m } from '#lib/paraglide/messages.js';
  import type { LayoutData } from './$types';

  let { children, data }: { children: Snippet; data: LayoutData } = $props();

  let siteId = $derived(page.params.siteId);
  let basePath = $derived(data.monoSite ? '/admin' : `/app/sites/${siteId}`);
  let isEditorPage = $derived(page.url.pathname.includes('/editor'));

  /** Contexte d'extension courant pour afficher la barre IA flottante en bas (intégrée ou satellite). */
  let extensionAiContext = $derived.by(() => {
    if (!siteId || isEditorPage) return null;
    const pathname = page.url.pathname;
    const relPath = pathname.startsWith(basePath) ? pathname.slice(basePath.length) || '/' : '';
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
  {#if data.siteRole === 'owner' && siteId}
    <!-- Seul le propriétaire peut télécharger le site : c'est lui qui garde une copie sur son ordinateur. -->
    <FolderBackupRunner {siteId} siteSlug={data.siteSlug} base={`${data.monoSite ? '/admin' : `/app/sites/${siteId}`}/backups`} />
  {/if}
  <!-- Admin panel layout with sidebar -->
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
      {#if extensionAiContext && siteId}
        <ExtensionAiBar
          {siteId}
          kind={extensionAiContext.kind}
          extensionId={extensionAiContext.kind === 'builtin' ? extensionAiContext.extensionId : undefined}
          screenPath={extensionAiContext.kind === 'satellite' ? extensionAiContext.screenPath : undefined}
          label={extensionAiContext.label}
        />
      {/if}
    </main>
  </div>
{/if}

<style>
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
