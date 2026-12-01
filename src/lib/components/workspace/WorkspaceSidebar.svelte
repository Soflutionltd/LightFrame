<!--
  LIGHTFRAME - Workspace sidebar (Webflow-style)
-->
<script lang="ts">
  import { page } from '$app/state';
  import { Layout, Settings } from '#lib/components/icons.js';
  import { m } from '#lib/paraglide/messages.js';

  /** Sur mobile, la barre est un tiroir hors écran tant qu'elle n'est pas ouverte. */
  let { mobileOpen = false }: { mobileOpen?: boolean } = $props();

  let pathname = $derived(page.url.pathname.replace(/\/+$/, '') || '/');
  let allSitesActive = $derived(pathname === '/app');
  let settingsActive = $derived(pathname === '/app/settings' || pathname.startsWith('/app/settings/'));
</script>

<aside
  id="workspace-sidebar"
  class="ws-sidebar"
  class:mobile-open={mobileOpen}
  aria-label={m.ws_nav_aria()}
>
  <nav class="ws-nav">
    <a href="/app" class="ws-link" class:active={allSitesActive} data-sveltekit-preload-data="hover">
      <Layout size={18} aria-hidden="true" />
      <span>{m.nav_all_sites()}</span>
    </a>
    <a href="/app/settings" class="ws-link" class:active={settingsActive} data-sveltekit-preload-data="hover">
      <Settings size={18} aria-hidden="true" />
      <span>{m.nav_settings()}</span>
    </a>
  </nav>
</aside>

<style>
  .ws-sidebar {
    width: 240px;
    flex-shrink: 0;
    background: var(--color-bg-primary);
    border-right: 1px solid var(--color-border);
    display: flex;
    flex-direction: column;
    min-height: 0;
  }

  .ws-nav {
    display: flex;
    flex-direction: column;
    padding: 6px 8px;
    gap: 2px;
  }

  .ws-link {
    position: relative;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 9px 12px;
    border-radius: 8px;
    font-size: 14px;
    font-weight: 500;
    color: var(--color-text-secondary);
    text-decoration: none;
    transition: all var(--transition-fast);
  }

  .ws-link :global(svg) {
    flex-shrink: 0;
    color: var(--color-text-muted);
  }

  .ws-link:hover {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .ws-link.active {
    color: var(--color-info);
    background: var(--color-info-bg);
  }

  .ws-link.active::before {
    content: '';
    position: absolute;
    left: 0;
    top: 6px;
    bottom: 6px;
    width: 3px;
    border-radius: 0 3px 3px 0;
    background: var(--color-info);
  }

  .ws-link.active :global(svg) {
    color: var(--color-info);
  }

  @media (max-width: 768px) {
    .ws-sidebar {
      position: fixed;
      inset: 0 auto 0 0;
      z-index: var(--z-modal);
      width: min(280px, 85vw);
      overflow-y: auto;
      transform: translateX(-100%);
      visibility: hidden;
      transition:
        transform var(--transition-smooth),
        visibility 0s linear 0.3s;
    }

    .ws-sidebar.mobile-open {
      transform: none;
      visibility: visible;
      box-shadow: var(--shadow-xl);
      transition: transform var(--transition-smooth);
    }
  }

  @media (max-width: 768px) and (prefers-reduced-motion: reduce) {
    .ws-sidebar,
    .ws-sidebar.mobile-open {
      transition: none;
    }
  }
</style>
