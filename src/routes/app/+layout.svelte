<!--
  LIGHTFRAME - App Layout
  Layout for authenticated app routes
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { setContext } from 'svelte';
  import { browser } from '$app/env';
  import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
  import { page, updated } from '$app/state';
  import AdminChrome from '#lib/components/app/AdminChrome.svelte';
  import UpdateBanner from '#lib/components/app/UpdateBanner.svelte';
  import { Loader2 } from '#lib/components/icons.js';
  import { WorkspaceSidebar, WorkspaceTopbar } from '#lib/components/workspace/index.js';
  import BrandHead from '#lib/components/brand/BrandHead.svelte';
  import { useSession } from '#lib/auth-client.js';
  import { isSupabaseConfigured } from '#lib/supabase/client.js';
  import { isWorkspaceShellPath } from '#lib/utils/workspace-shell.js';
  import { m } from '#lib/paraglide/messages.js';

  let { children }: { children: Snippet } = $props();

  const sessionAtom = useSession();

  type AppUser = { id: string; email: string; name?: string | null };

  type SessionData = { user: AppUser } | null;

  let sessionSnap = $state(sessionAtom.get());

  $effect(() => {
    return sessionAtom.subscribe((value) => {
      sessionSnap = value;
    });
  });

  type AppAuthContext = {
    session: SessionData;
    user: AppUser | null;
    ready: boolean;
  };

  setContext<AppAuthContext>('lightframe-app-auth', {
    get session() {
      return (sessionSnap.data ?? null) as SessionData;
    },
    get user() {
      const u = sessionSnap.data?.user;
      return (u ?? null) as AppUser | null;
    },
    get ready() {
      if (!isSupabaseConfigured) return true;
      return !sessionSnap.isPending && sessionSnap.data != null;
    }
  });

  $effect(() => {
    if (!browser) return;
    if (!isSupabaseConfigured) return;
    if (sessionSnap.isPending) return;
    if (!sessionSnap.data) {
      void goto('/admin');
      return;
    }
    // 2FA obligatoire : pas d'accès au tableau de bord tant qu'elle n'est pas activée.
    const u = sessionSnap.data.user as { twoFactorEnabled?: boolean | null };
    if (u && u.twoFactorEnabled !== true) {
      void goto('/admin/2fa-setup');
    }
  });

  let showWorkspaceChrome = $derived(isWorkspaceShellPath(page.url.pathname));

  let workspaceNavOpen = $state(false);

  afterNavigate(() => {
    workspaceNavOpen = false;
  });

  // Nouvelle version installée : le prochain changement de page charge la page entière,
  // donc la nouvelle version, au lieu de garder l'ancien code en mémoire.
  beforeNavigate(({ willUnload, to }) => {
    if (updated.current && !willUnload && to?.url) {
      location.href = to.url.href;
    }
  });
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && (workspaceNavOpen = false)} />
<BrandHead />
<UpdateBanner />
<AdminChrome />

{#if sessionSnap.isPending}
  <div class="lf-app-auth-loading" aria-busy="true" aria-live="polite">
    <Loader2 class="lf-app-auth-spinner" size={28} aria-hidden="true" />
    <p class="lf-app-auth-label">{m.common_loading()}</p>
  </div>
{:else if sessionSnap.data}
  {#if showWorkspaceChrome}
    {@const u = sessionSnap.data.user}
    <div class="lf-workspace-shell">
      <WorkspaceTopbar
        userName={u.name?.trim() ? String(u.name) : ''}
        userEmail={u.email ?? ''}
        menuOpen={workspaceNavOpen}
        onmenu={() => (workspaceNavOpen = true)}
      />
      <div class="lf-workspace-body">
        <WorkspaceSidebar mobileOpen={workspaceNavOpen} />
        {#if workspaceNavOpen}
          <button
            type="button"
            class="lf-workspace-backdrop"
            aria-label={m.nav_close_menu()}
            onclick={() => (workspaceNavOpen = false)}
          ></button>
        {/if}
        <main class="lf-workspace-main">
          {@render children()}
        </main>
      </div>
    </div>
  {:else}
    {@render children()}
  {/if}
{:else if !isSupabaseConfigured}
  {@render children()}
{:else}
  <div class="lf-app-auth-loading" aria-busy="true" aria-live="polite">
    <Loader2 class="lf-app-auth-spinner" size={28} aria-hidden="true" />
    <p class="lf-app-auth-label">{m.common_loading()}</p>
  </div>
{/if}

<style>
  .lf-app-auth-loading {
    min-height: 100vh;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 16px;
    background: var(--color-bg-secondary);
    color: var(--color-text-secondary);
    font-size: 0.9375rem;
  }

  :global(.lf-app-auth-spinner) {
    color: var(--color-primary);
    animation: lf-spin 0.8s linear infinite;
  }

  @keyframes lf-spin {
    to {
      transform: rotate(360deg);
    }
  }

  .lf-app-auth-label {
    margin: 0;
  }

  .lf-workspace-shell {
    min-height: 100vh;
    display: flex;
    flex-direction: column;
    background: var(--color-bg-secondary);
  }

  .lf-workspace-body {
    flex: 1;
    display: flex;
    min-height: 0;
  }

  .lf-workspace-main {
    flex: 1;
    min-width: 0;
    overflow: auto;
    display: flex;
    flex-direction: column;
  }

  .lf-workspace-backdrop {
    display: none;
  }

  @media (max-width: 768px) {
    .lf-workspace-backdrop {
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
