<!--
  LIGHTFRAME — Workspace dashboard (all sites)
  Svelte 5 runes — no shell chrome (layout handles chrome when present)
-->
<script lang="ts">
  import { browser } from '$app/env';
  import {
    Plus,
    Search,
    LayoutGrid,
    List,
    MoreHorizontal,
    Trash2,
    Loader2,
    Layout,
    ArrowUpDown
  } from '#lib/components/icons.js';
  import {
    getUserSites,
    deleteSite,
    isSupabaseConfigured
  } from '#lib/supabase/index.js';
  import type { Site } from '#lib/types/index.js';
  import type { PageData } from './$types';
  import { m } from '#lib/paraglide/messages.js';

  let { data }: { data: PageData } = $props();

  const GRADIENTS: string[] = [
    'linear-gradient(135deg, #0d9488 0%, #0f766e 100%)',
    'linear-gradient(135deg, #ea580c 0%, #c2410c 100%)',
    'linear-gradient(135deg, #7c3aed 0%, #5b21b6 100%)',
    'linear-gradient(135deg, #0891b2 0%, #0e7490 100%)',
    'linear-gradient(135deg, #ca8a04 0%, #a16207 100%)',
    'linear-gradient(135deg, #db2777 0%, #9d174d 100%)'
  ];

  const DEMO_SITES: Site[] = [
    {
      id: 'demo-1',
      user_id: '00000000-0000-0000-0000-000000000000',
      name: 'Studio North',
      slug: 'studio-north',
      global_styles: {},
      seo_defaults: {},
      settings: {},
      extensions: [],
      is_published: true,
      created_at: new Date(Date.now() - 86400000 * 5).toISOString(),
      updated_at: new Date(Date.now() - 3600000 * 2).toISOString()
    },
    {
      id: 'demo-2',
      user_id: '00000000-0000-0000-0000-000000000000',
      name: 'Portfolio 2026',
      slug: 'portfolio-2026',
      global_styles: {},
      seo_defaults: {},
      settings: {},
      extensions: [],
      is_published: false,
      created_at: new Date(Date.now() - 86400000 * 12).toISOString(),
      updated_at: new Date(Date.now() - 86400000).toISOString()
    },
    {
      id: 'demo-3',
      user_id: '00000000-0000-0000-0000-000000000000',
      name: 'Agency Collective',
      slug: 'agency-collective',
      global_styles: {},
      seo_defaults: {},
      settings: {},
      extensions: [],
      is_published: true,
      created_at: new Date(Date.now() - 86400000 * 2).toISOString(),
      updated_at: new Date().toISOString()
    }
  ];

  let viewMode = $state<'grid' | 'list'>('grid');
  let searchQuery = $state('');
  let sortCreated = $state<'newest' | 'oldest'>('newest');
  let sites = $state<Site[]>([]);
  let loading = $state(true);
  let loadError = $state<string | null>(null);
  let deletingId = $state<string | null>(null);
  let openMenuId = $state<string | null>(null);
  let usesServerSites = $derived(data.source === 'd1');

  function gradientForId(id: string): string {
    let h = 0;
    for (let i = 0; i < id.length; i++) {
      h = (h + id.charCodeAt(i) * (i + 1)) % GRADIENTS.length;
    }
    return GRADIENTS[h] ?? GRADIENTS[0];
  }

  let filteredSites = $derived.by(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = [...sites];
    if (q) {
      list = list.filter(
        (s) =>
          s.name.toLowerCase().includes(q) || s.slug.toLowerCase().includes(q)
      );
    }
    list.sort((a, b) => {
      const ta = new Date(a.created_at).getTime();
      const tb = new Date(b.created_at).getTime();
      return sortCreated === 'newest' ? tb - ta : ta - tb;
    });
    return list;
  });

  async function refreshSites(): Promise<void> {
    if (usesServerSites) {
      sites = (data.sites ?? []).map((s) => ({ ...s }));
      return;
    }
    if (!isSupabaseConfigured) {
      sites = DEMO_SITES;
      return;
    }
    const rows = await getUserSites();
    sites = rows.map((s) => ({ ...s }));
  }

  $effect(() => {
    if (usesServerSites) {
      sites = (data.sites ?? []).map((s) => ({ ...s }));
      loading = false;
      loadError = null;
      return;
    }
    if (!browser) return;
    let cancelled = false;
    (async () => {
      loading = true;
      loadError = null;
      try {
        await refreshSites();
      } catch (e) {
        if (!cancelled) {
          loadError =
            e instanceof Error ? e.message : m.ws_load_failed();
        }
      } finally {
        if (!cancelled) loading = false;
      }
    })();
    return () => {
      cancelled = true;
    };
  });

  $effect(() => {
    if (!openMenuId) return;
    function onDocClick(e: MouseEvent) {
      const t = e.target;
      if (t instanceof Element && t.closest('.menu-wrap')) return;
      openMenuId = null;
    }
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  });

  async function handleDelete(site: Site): Promise<void> {
    openMenuId = null;
    if (!confirm(m.ws_delete_confirm({ name: site.name }))) return;
    deletingId = site.id;
    try {
      if (usesServerSites) {
        const res = await fetch(`/api/sites/${site.id}`, { method: 'DELETE' });
        if (!res.ok) {
          const msg = await res.text().catch(() => '');
          throw new Error(msg || m.common_delete_failed());
        }
        sites = sites.filter((s) => s.id !== site.id);
      } else if (isSupabaseConfigured) {
        await deleteSite(site.id);
        await refreshSites();
      } else {
        sites = sites.filter((s) => s.id !== site.id);
      }
    } catch (e) {
      loadError = e instanceof Error ? e.message : m.common_delete_failed();
    } finally {
      deletingId = null;
    }
  }

  function toggleMenu(siteId: string, e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    openMenuId = openMenuId === siteId ? null : siteId;
  }
</script>

<svelte:head>
  <title>{m.nav_all_sites()} — Lightframe</title>
</svelte:head>

<div class="workspace-page lf-ambient">
  <header class="page-head">
    <h1 class="page-title">{m.nav_all_sites()}</h1>
  </header>

  <div class="toolbar">
    <div class="toolbar-left">
      <label class="search-wrap">
        <Search size={18} class="search-ico" aria-hidden="true" />
        <input
          type="search"
          class="search-input"
          placeholder={m.ws_search()}
          aria-label={m.ws_search()}
          bind:value={searchQuery}
          autocomplete="off"
        />
      </label>
      <div class="select-wrap">
        <ArrowUpDown size={16} class="select-ico" aria-hidden="true" />
        <select class="sort-select" bind:value={sortCreated} aria-label={m.ws_sort_aria()}>
          <option value="newest">{m.ws_sort_newest()}</option>
          <option value="oldest">{m.ws_sort_oldest()}</option>
        </select>
      </div>
    </div>
    <div class="toolbar-right">
      <div class="view-toggle" role="group" aria-label={m.ws_view_aria()}>
        <button
          type="button"
          class="view-btn"
          class:active={viewMode === 'grid'}
          onclick={() => (viewMode = 'grid')}
          aria-pressed={viewMode === 'grid'}
          title={m.ws_grid()}
          aria-label={m.ws_grid()}
        >
          <LayoutGrid size={18} />
        </button>
        <button
          type="button"
          class="view-btn"
          class:active={viewMode === 'list'}
          onclick={() => (viewMode = 'list')}
          aria-pressed={viewMode === 'list'}
          title={m.ws_list()}
          aria-label={m.ws_list()}
        >
          <List size={18} />
        </button>
      </div>
      <a href="/app/sites/new" class="btn-primary">
        <Plus size={18} aria-hidden="true" />
        {m.ws_new_site()}
      </a>
    </div>
  </div>

  {#if loading}
    <div class="state-card">
      <Loader2 size={36} class="spin" aria-hidden="true" />
      <p>{m.ws_loading()}</p>
    </div>
  {:else if loadError}
    <div class="state-card state-error">
      <p>{loadError}</p>
      <button
        type="button"
        class="btn-secondary"
        onclick={async () => {
          loadError = null;
          loading = true;
          try {
            await refreshSites();
          } catch (e) {
            loadError =
              e instanceof Error ? e.message : m.ws_load_failed();
          } finally {
            loading = false;
          }
        }}
      >
        {m.ws_retry()}
      </button>
    </div>
  {:else if sites.length === 0}
    <div class="empty-card">
      <div class="empty-illu" aria-hidden="true">
        <Layout size={56} />
      </div>
      <h2 class="empty-title">{m.ws_empty_title()}</h2>
      <p class="empty-desc">{m.ws_empty_text()}</p>
      <a href="/app/sites/new" class="btn-primary">
        <Plus size={18} aria-hidden="true" />
        {m.ws_create_first()}
      </a>
    </div>
  {:else}
    <ul
      class="site-list"
      class:grid={viewMode === 'grid'}
      class:list={viewMode === 'list'}
    >
      {#each filteredSites as site (site.id)}
        {@const grad = gradientForId(site.id)}
        <li class="site-li">
          <article class="site-card">
            <div class="thumb" style:background={grad} aria-hidden="true"></div>
            <div class="card-body">
              <div class="card-topline">
                <div class="menu-wrap">
                  <button
                    type="button"
                    class="icon-hit"
                    aria-label={m.ws_menu_for({ name: site.name })}
                    aria-expanded={openMenuId === site.id}
                    onclick={(e) => toggleMenu(site.id, e)}
                  >
                    <MoreHorizontal size={20} />
                  </button>
                  {#if openMenuId === site.id}
                    <div class="menu-pop" role="menu">
                      <button
                        type="button"
                        class="menu-item danger"
                        role="menuitem"
                        disabled={deletingId === site.id}
                        onclick={() => void handleDelete(site)}
                      >
                        {#if deletingId === site.id}
                          <Loader2 size={16} class="spin" />
                        {:else}
                          <Trash2 size={16} />
                        {/if}
                        {m.ws_delete_site()}
                      </button>
                    </div>
                  {/if}
                </div>
              </div>
              <h2 class="site-name">{site.name}</h2>
              <a href="/app/sites/{site.id}" class="view-link">{m.ws_open()}</a>
            </div>
          </article>
        </li>
      {/each}
    </ul>
    {#if filteredSites.length === 0 && sites.length > 0}
      <p class="no-match">{m.ws_no_match()}</p>
    {/if}
  {/if}
</div>

<style>
  .workspace-page {
    min-height: 100%;
    padding: 40px 32px 64px;
    max-width: 1280px;
    margin: 0 auto;
  }

  .page-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 20px;
    margin-bottom: 28px;
  }

  .page-title {
    margin: 0;
    font-size: 1.75rem;
    font-weight: 700;
    letter-spacing: -0.025em;
    color: var(--color-text-primary);
    line-height: 1.15;
  }

  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 28px;
  }

  .toolbar-left {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
    min-width: 0;
    flex: 1;
  }

  .toolbar-right {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
  }

  .search-wrap {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    flex: 1;
    max-width: 320px;
    padding: 0 14px;
    height: 42px;
    background: var(--glass-bg);
    border: 1px solid var(--glass-border);
    border-radius: var(--radius-full);
    box-shadow: inset 0 1px 0 var(--glass-highlight);
  }

  :global(.search-ico) {
    flex-shrink: 0;
    color: var(--color-text-muted);
  }

  .search-input {
    flex: 1;
    min-width: 0;
    border: none;
    background: transparent;
    font-size: 0.9375rem;
    color: var(--color-text-primary);
    outline: none;
  }

  .search-input::placeholder {
    color: var(--color-text-muted);
  }

  .select-wrap {
    position: relative;
    display: flex;
    align-items: center;
  }

  :global(.select-ico) {
    position: absolute;
    left: 12px;
    color: var(--color-text-muted);
    pointer-events: none;
  }

  .sort-select {
    height: 42px;
    padding: 0 14px 0 36px;
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--color-text-primary);
    background: var(--glass-bg);
    border: 1px solid var(--glass-border);
    border-radius: var(--radius-full);
    cursor: pointer;
    appearance: none;
    min-width: 200px;
    box-shadow: inset 0 1px 0 var(--glass-highlight);
  }

  .view-toggle {
    display: flex;
    border: 1px solid var(--glass-border);
    border-radius: var(--radius-full);
    overflow: hidden;
    background: var(--glass-bg);
    box-shadow: inset 0 1px 0 var(--glass-highlight);
    padding: 3px;
    gap: 2px;
  }

  .view-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 34px;
    border: none;
    background: transparent;
    color: var(--color-text-muted);
    cursor: pointer;
    transition: all var(--transition-fast);
    border-radius: var(--radius-full);
  }

  .view-btn:hover {
    color: var(--color-text-primary);
    background: var(--color-bg-tertiary);
  }

  .view-btn.active {
    color: var(--color-on-primary);
    background: var(--color-primary);
  }

  .btn-primary {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 10px 20px;
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--color-on-primary);
    background: var(--color-primary);
    border-radius: var(--radius-full);
    text-decoration: none;
    transition: all var(--transition-fast);
    border: none;
    cursor: pointer;
    white-space: nowrap;
  }

  .btn-primary:hover {
    background: var(--color-primary);
    filter: brightness(1.02);
  }

  .btn-secondary {
    padding: 10px 18px;
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--color-text-primary);
    background: var(--glass-bg);
    border: 1px solid var(--glass-border);
    border-radius: var(--radius-full);
    cursor: pointer;
  }

  .state-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 16px;
    padding: 48px 32px;
    text-align: center;
    background: var(--glass-bg);
    border: 1px solid var(--glass-border);
    border-radius: var(--radius-2xl);
  }

  .state-card p {
    margin: 0;
    color: var(--color-text-secondary);
  }

  .state-error p {
    color: var(--color-error);
  }

  :global(.spin) {
    animation: spin 0.75s linear infinite;
    color: var(--color-primary);
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .empty-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    padding: 64px 32px;
    background: var(--glass-bg);
    border: 1px solid var(--glass-border);
    border-radius: var(--radius-2xl);
  }

  .empty-illu {
    width: 112px;
    height: 112px;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 16px;
    background: var(--color-bg-tertiary);
    color: var(--color-text-secondary);
    margin-bottom: 24px;
  }

  .empty-title {
    margin: 0 0 8px;
    font-size: 1.375rem;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: var(--color-text-primary);
  }

  .empty-desc {
    margin: 0 0 28px;
    max-width: 36ch;
    font-size: 1rem;
    line-height: 1.65;
    color: var(--color-text-secondary);
    text-wrap: balance;
  }

  .site-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 20px;
  }

  .site-list.grid {
    grid-template-columns: 1fr;
  }

  @media (max-width: 639px) {
    .toolbar-left {
      flex-basis: 100%;
    }

    .search-wrap {
      flex: 1 1 160px;
      max-width: none;
    }

    .select-wrap {
      flex: 1 1 160px;
    }

    .sort-select {
      width: 100%;
      min-width: 0;
    }
  }

  @media (min-width: 640px) {
    .site-list.grid {
      grid-template-columns: repeat(2, 1fr);
    }
  }

  @media (min-width: 1024px) {
    .site-list.grid {
      grid-template-columns: repeat(3, 1fr);
    }
  }

  .site-list.list {
    grid-template-columns: 1fr;
  }

  .site-li {
    min-width: 0;
  }

  .site-card {
    background: var(--glass-bg);
    border: 1px solid var(--glass-border);
    border-radius: var(--radius-2xl);
    overflow: hidden;
    transition:
      border-color var(--transition-fast),
      box-shadow var(--transition-fast);
    box-shadow: var(--glass-shadow), inset 0 1px 0 var(--glass-highlight);
    transition: transform 0.4s var(--ease-out), box-shadow var(--transition-fast);
  }

  .site-card:hover {

    box-shadow: var(--shadow-lg), inset 0 1px 0 var(--glass-highlight);
    transform: translateY(-2px);
  }

  @media (prefers-reduced-motion: reduce) {
    .site-card:hover {
      transform: none;
    }
  }

  .site-list.list .site-card {
    display: flex;
    flex-direction: row;
    align-items: stretch;
  }

  .thumb {
    height: 200px;
    width: 100%;
    flex-shrink: 0;
  }

  .site-list.list .thumb {
    width: min(280px, 38%);
    height: auto;
    min-height: 140px;
    max-height: 200px;
  }

  .card-body {
    padding: 20px 24px 24px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    flex: 1;
    min-width: 0;
    position: relative;
  }

  .site-list.list .card-body {
    padding: 20px 24px;
  }

  .card-topline {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 12px;
    margin-bottom: 4px;
  }

  .site-name {
    margin: 0;
    font-size: 1.0625rem;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: var(--color-text-primary);
    line-height: 1.25;
    word-break: break-word;
  }

  .view-link {
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--color-text-muted);
    text-decoration: none;
    margin-top: 4px;
    width: fit-content;
    transition: color var(--transition-fast);
  }

  .view-link:hover {
    color: var(--color-primary);
  }

  .menu-wrap {
    position: relative;
    flex-shrink: 0;
  }

  .icon-hit {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border: none;
    border-radius: var(--radius-full);
    background: transparent;
    color: var(--color-text-muted);
    cursor: pointer;
    transition: all var(--transition-fast);
  }

  .icon-hit:hover {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .menu-pop {
    position: absolute;
    top: calc(100% + 4px);
    right: 0;
    min-width: 160px;
    padding: 6px;
    background: var(--glass-bg-active);
    border: 1px solid var(--glass-border);
    border-radius: var(--radius-xl);
    box-shadow: var(--shadow-lg), inset 0 1px 0 var(--glass-highlight);
    z-index: var(--z-dropdown);
    -webkit-backdrop-filter: blur(40px) saturate(190%);
    backdrop-filter: blur(40px) saturate(190%);
  }

  .menu-item {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 10px 12px;
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--color-text-primary);
    background: transparent;
    border: none;
    border-radius: var(--radius-md);
    cursor: pointer;
    text-align: left;
    transition: background var(--transition-fast);
  }

  .menu-item:hover:not(:disabled) {
    background: var(--color-bg-tertiary);
  }

  .menu-item.danger {
    color: var(--color-error);
  }

  .menu-item:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .no-match {
    margin: 24px 0 0;
    text-align: center;
    font-size: 0.9375rem;
    color: var(--color-text-muted);
  }
</style>
