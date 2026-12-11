<!--
  LIGHTFRAME - Workspace top bar (Webflow-style dashboard chrome)
-->
<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { Menu, ChevronDown, LogOut, User, Settings } from '#lib/components/icons.js';
  import { signOut } from '#lib/auth-client.js';
  import LightframeLogo from '#lib/components/brand/LightframeLogo.svelte';
  import { m } from '#lib/paraglide/messages.js';

  let {
    userName = '',
    userEmail = '',
    userAvatar = '',
    menuOpen = false,
    onmenu
  }: {
    userName?: string;
    userEmail?: string;
    userAvatar?: string;
    /** Tiroir de navigation ouvert (mobile). */
    menuOpen?: boolean;
    onmenu?: () => void;
  } = $props();

  let userMenuOpen = $state(false);
  let userMenuRoot: HTMLDivElement | null = $state(null);

  let pathname = $derived(page.url.pathname);
  let dashboardActive = $derived(
    pathname === '/app' || pathname === '/app/'
  );

  let initials = $derived.by(() => {
    const n = userName.trim();
    if (n) {
      const parts = n.split(/\s+/).filter(Boolean);
      if (parts.length >= 2) {
        return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
      }
      return n.slice(0, 2).toUpperCase();
    }
    const local = userEmail.split('@')[0] ?? '';
    if (local.length >= 2) return local.slice(0, 2).toUpperCase();
    return local.charAt(0).toUpperCase() || '?';
  });

  function closeUserMenu() {
    userMenuOpen = false;
  }

  function toggleUserMenu(e: MouseEvent) {
    e.stopPropagation();
    userMenuOpen = !userMenuOpen;
  }

  $effect(() => {
    if (!userMenuOpen) return;
    function onDocClick(e: MouseEvent) {
      const t = e.target;
      if (t instanceof Node && userMenuRoot?.contains(t)) return;
      userMenuOpen = false;
    }
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  });

  async function handleSignOut() {
    closeUserMenu();
    await signOut();
    await goto('/admin');
  }
</script>

<header class="ws-topbar">
  <div class="ws-topbar-left">
    <button
      type="button"
      class="ws-icon-btn ws-menu-btn"
      aria-label={m.nav_open_menu()}
      aria-controls="workspace-sidebar"
      aria-expanded={menuOpen}
      onclick={() => onmenu?.()}
    >
      <Menu size={20} aria-hidden="true" />
    </button>
    <a href="/app" class="ws-logo" data-sveltekit-preload-data="hover"><LightframeLogo height={22} /></a>
    <nav class="ws-nav-primary" aria-label={m.ws_nav_aria()}>
      <a
        href="/app"
        class="ws-nav-link"
        class:active={dashboardActive}
        data-sveltekit-preload-data="hover"
      >
        {m.nav_dashboard()}
      </a>
    </nav>
  </div>

  <div class="ws-topbar-center" aria-hidden="true"></div>

  <div class="ws-topbar-right">
    <div class="ws-user-wrap" bind:this={userMenuRoot}>
      <button
        type="button"
        class="ws-avatar-trigger"
        aria-expanded={userMenuOpen}
        aria-haspopup="true"
        onclick={toggleUserMenu}
      >
        {#if userAvatar}
          <img src={userAvatar} alt="" class="ws-avatar-img" width="32" height="32" />
        {:else}
          <span class="ws-avatar-initials" aria-hidden="true">{initials}</span>
        {/if}
        <span class="ws-avatar-chevron-wrap" aria-hidden="true">
          <ChevronDown size={16} />
        </span>
      </button>

      {#if userMenuOpen}
        <div class="ws-user-panel" role="menu">
          <div class="ws-user-panel-head">
            <p class="ws-user-panel-name">{userName || m.ws_account()}</p>
            {#if userEmail}
              <p class="ws-user-panel-email">{userEmail}</p>
            {/if}
          </div>
          <a
            href="/app/profile"
            class="ws-user-item"
            role="menuitem"
            data-sveltekit-preload-data="hover"
            onclick={closeUserMenu}
          >
            <User size={18} />
            {m.nav_profile()}
          </a>
          <a
            href="/app/settings"
            class="ws-user-item"
            role="menuitem"
            data-sveltekit-preload-data="hover"
            onclick={closeUserMenu}
          >
            <Settings size={18} />
            {m.nav_settings()}
          </a>
          <button type="button" class="ws-user-item ws-user-item-danger" role="menuitem" onclick={handleSignOut}>
            <LogOut size={18} />
            {m.nav_sign_out()}
          </button>
        </div>
      {/if}
    </div>
  </div>
</header>

<style>
  .ws-topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 56px;
    padding: 0 20px;
    background: var(--color-bg-primary);
    border-bottom: 1px solid var(--color-border);
    flex-shrink: 0;
    z-index: 40;
  }

  .ws-topbar-left {
    display: flex;
    align-items: center;
    gap: 24px;
    min-width: 0;
  }

  .ws-logo {
    display: flex;
    align-items: center;
    color: var(--color-text-primary);
    text-decoration: none;
    flex-shrink: 0;
  }

  .ws-nav-primary {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .ws-nav-link {
    padding: 8px 12px;
    border-radius: 8px;
    font-size: 14px;
    font-weight: 500;
    color: var(--color-text-secondary);
    text-decoration: none;
    transition: all var(--transition-fast);
  }

  .ws-nav-link:hover {
    color: var(--color-text-primary);
    background: var(--color-bg-tertiary);
  }

  .ws-nav-link.active {
    color: var(--color-info);
    background: var(--color-info-bg);
  }

  .ws-topbar-center {
    flex: 1;
  }

  .ws-topbar-right {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .ws-icon-btn {
    position: relative;
    width: 40px;
    height: 40px;
    display: flex;
    align-items: center;
    justify-content: center;
    border: none;
    border-radius: 10px;
    background: transparent;
    color: var(--color-text-secondary);
    cursor: pointer;
    transition: all var(--transition-fast);
  }

  .ws-icon-btn:hover {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .ws-user-wrap {
    position: relative;
    margin-left: 4px;
  }

  .ws-avatar-trigger {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 8px 4px 4px;
    border: none;
    border-radius: 9999px;
    background: transparent;
    cursor: pointer;
    transition: background var(--transition-fast);
  }

  .ws-avatar-trigger:hover {
    background: var(--color-bg-tertiary);
  }

  .ws-avatar-img {
    width: 32px;
    height: 32px;
    border-radius: 9999px;
    object-fit: cover;
  }

  .ws-avatar-initials {
    width: 32px;
    height: 32px;
    border-radius: 9999px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 12px;
    font-weight: 700;
    color: var(--color-on-primary);
    background: linear-gradient(135deg, var(--color-primary), var(--color-primary-dark));
  }

  .ws-avatar-chevron-wrap {
    display: flex;
    color: var(--color-text-muted);
  }

  .ws-user-panel {
    position: absolute;
    top: calc(100% + 8px);
    right: 0;
    min-width: 220px;
    padding: 8px;
    background: var(--color-bg-solid, #ffffff);
    border: 1px solid var(--color-border-hover);
    border-radius: 12px;
    box-shadow: var(--shadow-lg);
    z-index: 60;
  }

  .ws-user-panel-head {
    padding: 8px 10px 12px;
    border-bottom: 1px solid var(--color-border);
    margin-bottom: 6px;
  }

  .ws-user-panel-name {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .ws-user-panel-email {
    margin: 4px 0 0;
    font-size: 12px;
    color: var(--color-text-muted);
    word-break: break-all;
  }

  .ws-user-item {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 10px 12px;
    border: none;
    border-radius: 8px;
    background: transparent;
    font-size: 14px;
    font-weight: 500;
    color: var(--color-text-primary);
    text-align: left;
    text-decoration: none;
    cursor: pointer;
    transition: background var(--transition-fast);
  }

  .ws-user-item:hover {
    background: var(--color-bg-tertiary);
  }

  .ws-user-item-danger {
    color: var(--color-error);
  }

  .ws-user-item-danger:hover {
    background: var(--color-error-bg);
  }

  .ws-menu-btn {
    display: none;
  }

  @media (max-width: 768px) {
    .ws-topbar {
      padding: 0 12px;
    }

    .ws-topbar-left {
      gap: 8px;
    }

    .ws-menu-btn {
      display: flex;
    }

    .ws-nav-primary {
      display: none;
    }
  }
</style>
