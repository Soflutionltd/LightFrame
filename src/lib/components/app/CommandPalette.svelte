<!--
  LIGHTFRAME - Command Palette (⌘K)
  Global power-user launcher: navigate, create, switch theme, search.
  Mounted once globally. Opens on Cmd/Ctrl+K.
-->
<script lang="ts">
  import { tick } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { ui } from '#lib/stores/ui.svelte.js';
  import {
    Search,
    LayoutDashboard,
    FileText,
    Image as ImageIcon,
    Layout,
    Layers,
    Frame,
    Users,
    Settings,
    Palette,
    Plus,
    Moon,
    Sun,
    CornerDownLeft,
    Zap,
    Puzzle
  } from '#lib/components/icons.js';
  import { browser } from '$app/env';
  import type { Artwork, Post } from '#lib/types/content.js';
  import { readDemoArtworks } from '#lib/utils/demo-artworks.js';
  import { isAdminChromePath } from '#lib/utils/admin-chrome.js';
  import { hasExtension, parseExtensions } from '#lib/extensions/index.js';
  import { extensionAdmin } from '#lib/extensions/admin.js';
  import { activeLinkedScreens, parseLinkedScreens } from '#lib/extensions/linked-screens.js';
  import type { SidebarCollection } from '#lib/utils/collections.js';
  import { m } from '#lib/paraglide/messages.js';

  type IconComp = typeof Search;

  interface Command {
    id: string;
    label: string;
    group: 'Œuvres' | 'Articles' | 'Navigation' | 'Create' | 'Preferences';
    icon: IconComp;
    keywords?: string;
    sublabel?: string;
    run: () => void | Promise<void>;
  }

  let siteId = $derived(page.params.siteId ?? '');
  let monoAdmin = $derived(
    (page.url.pathname === '/admin' || page.url.pathname.startsWith('/admin/')) &&
      !page.url.pathname.startsWith('/admin/login') &&
      !page.url.pathname.startsWith('/admin/2fa') &&
      !page.url.pathname.startsWith('/admin/verify')
  );
  /** Extensions du site courant (données du layout du site ; aucune hors d'un site). */
  let extensions = $derived(Array.isArray(page.data.extensions) ? parseExtensions(page.data.extensions) : []);
  let galleryActive = $derived(hasExtension(extensions, 'gallery'));
  let linkedScreens = $derived(
    Array.isArray(page.data.linkedScreens) ? activeLinkedScreens(parseLinkedScreens(page.data.linkedScreens)) : []
  );
  let sidebarCollections = $derived(
    Array.isArray(page.data.sidebarCollections) ? (page.data.sidebarCollections as SidebarCollection[]) : []
  );
  let inputEl = $state<HTMLInputElement | null>(null);
  let query = $state('');
  let activeIndex = $state(0);
  let artworks = $state<Artwork[]>([]);
  let posts = $state<Post[]>([]);
  let loadFailed = $state(false);

  function close() {
    ui.closeCommandPalette();
    query = '';
    activeIndex = 0;
  }

  async function navigate(href: string) {
    close();
    await goto(href);
  }

  let commands = $derived.by<Command[]>(() => {
    const base = monoAdmin ? '/admin' : siteId ? `/app/sites/${siteId}` : '';
    const list: Command[] = [];

    if (siteId || monoAdmin) {
      const contributed = extensionAdmin(extensions).commands.map((command) => ({
        id: command.id,
        label: command.label,
        group: command.group,
        icon: command.icon,
        keywords: command.keywords,
        run: () => navigate(`${base}${command.path}`)
      }));
      list.push(
        { id: 'nav-dashboard', label: m.nav_dashboard(), group: 'Navigation', icon: LayoutDashboard, keywords: 'home overview', run: () => navigate(base) },
        { id: 'nav-posts', label: m.nav_posts(), group: 'Navigation', icon: FileText, keywords: 'blog articles', run: () => navigate(`${base}/blog`) },
        { id: 'nav-pages', label: m.nav_pages(), group: 'Navigation', icon: Layout, run: () => navigate(`${base}/pages`) },
        { id: 'nav-media', label: m.kbd_media_library(), group: 'Navigation', icon: ImageIcon, keywords: 'images files uploads', run: () => navigate(`${base}/media`) },
        { id: 'nav-collections', label: m.nav_collections(), group: 'Navigation', icon: Layers, run: () => navigate(`${base}/collections`) },
        { id: 'nav-appearance', label: m.nav_appearance(), group: 'Navigation', icon: Palette, keywords: 'theme templates menus', run: () => navigate(`${base}/appearance`) },
        { id: 'nav-users', label: m.nav_users(), group: 'Navigation', icon: Users, run: () => navigate(`${base}/users`) },
        { id: 'nav-tools', label: m.nav_tools(), group: 'Navigation', icon: Zap, keywords: 'export updates', run: () => navigate(`${base}/tools/export`) },
        { id: 'nav-settings', label: m.nav_settings(), group: 'Navigation', icon: Settings, run: () => navigate(`${base}/settings`) },
        { id: 'nav-extensions', label: m.nav_extensions(), group: 'Navigation', icon: Puzzle, keywords: 'plugins modules galerie', run: () => navigate(`${base}/extensions`) },
        { id: 'nav-builder', label: m.nav_open_builder(), group: 'Navigation', icon: Palette, keywords: 'editor design', run: () => navigate(`${base}/editor`) },
        { id: 'new-post', label: m.top_new_post(), group: 'Create', icon: Plus, run: () => navigate(`${base}/blog`) },
        { id: 'new-page', label: m.top_new_page(), group: 'Create', icon: Plus, run: () => navigate(`${base}/editor`) },
        ...contributed,
        ...sidebarCollections.map((col) => ({
          id: `collection:${col.slug}`,
          label: col.name,
          group: 'Navigation' as const,
          icon: Layers,
          keywords: `collection ${col.slug}`,
          run: () => navigate(`${base}/collections?collection=${encodeURIComponent(col.slug)}`)
        })),
        // Écran d'un autre Worker du même hôte : chargement complet, pas de navigation côté client.
        ...linkedScreens.map((screen) => ({
          id: `linked:${screen.path}`,
          label: screen.label,
          group: 'Navigation' as const,
          icon: Puzzle,
          keywords: screen.path,
          run: () => {
            close();
            window.location.assign(screen.path);
          }
        }))
      );
    } else {
      list.push({ id: 'nav-sites', label: m.nav_all_sites(), group: 'Navigation', icon: LayoutDashboard, run: () => navigate('/app') });
    }

    list.push({
      id: 'pref-theme',
      label: ui.theme === 'dark' ? m.cmd_light_theme() : m.cmd_dark_theme(),
      group: 'Preferences',
      icon: ui.theme === 'dark' ? Sun : Moon,
      keywords: 'dark light mode appearance toggle',
      run: () => {
        ui.toggleTheme();
        close();
      }
    });

    if (siteId) {
      list.push({
        id: 'pref-shortcuts',
        label: m.kbd_title(),
        group: 'Preferences',
        icon: Zap,
        keywords: 'raccourcis clavier help aide',
        run: () => {
          close();
          ui.openShortcuts();
        }
      });
    }

    return list;
  });

  let entityCommands = $derived.by<Command[]>(() => {
    if (!siteId) return [];
    const base = `/app/sites/${siteId}`;
    const q = query.trim().toLowerCase();

    let artList = artworks;
    let postList = posts;
    if (q) {
      artList = artworks.filter((a) => `${a.title} ${a.artist}`.toLowerCase().includes(q));
      postList = posts.filter((p) => `${p.title} ${p.category ?? ''}`.toLowerCase().includes(q));
    } else {
      // No query: surface the most recently updated items.
      artList = [...artworks].sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? '')).slice(0, 4);
      postList = [...posts].sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? '')).slice(0, 3);
    }

    const artCmds: Command[] = artList.slice(0, 6).map((a) => ({
      id: `art-${a.id}`,
      label: a.title || m.common_untitled(),
      group: 'Œuvres',
      icon: Frame,
      keywords: a.artist ?? '',
      sublabel: a.artist || undefined,
      run: () => navigate(`${base}/artworks/${a.id}`)
    }));

    const postCmds: Command[] = postList.slice(0, 5).map((p) => ({
      id: `post-${p.id}`,
      label: p.title || m.common_untitled(),
      group: 'Articles',
      icon: FileText,
      keywords: p.category ?? '',
      sublabel: p.status === 'published' ? m.common_published() : m.common_draft(),
      run: () => navigate(`${base}/blog/${p.id}`)
    }));

    return [...artCmds, ...postCmds];
  });

  let filtered = $derived.by(() => {
    const q = query.trim().toLowerCase();
    const staticMatches = q
      ? commands.filter((c) => `${c.label} ${c.keywords ?? ''}`.toLowerCase().includes(q))
      : commands;
    return [...entityCommands, ...staticMatches];
  });

  function groupLabel(group: Command['group']): string {
    switch (group) {
      case 'Œuvres':
        return m.cmd_group_artworks();
      case 'Articles':
        return m.cmd_group_posts();
      case 'Navigation':
        return m.cmd_group_navigation();
      case 'Create':
        return m.cmd_group_create();
      case 'Preferences':
        return m.cmd_group_preferences();
    }
  }

  let groups = $derived.by(() => {
    const order: Command['group'][] = ['Œuvres', 'Articles', 'Navigation', 'Create', 'Preferences'];
    return order
      .map((name) => ({ name, items: filtered.filter((c) => c.group === name) }))
      .filter((g) => g.items.length > 0);
  });

  // Keep activeIndex in range as the filtered list changes.
  $effect(() => {
    void filtered.length;
    if (activeIndex >= filtered.length) activeIndex = Math.max(0, filtered.length - 1);
  });

  // Focus the input whenever the palette opens.
  $effect(() => {
    if (ui.commandPaletteOpen) {
      query = '';
      activeIndex = 0;
      void tick().then(() => inputEl?.focus());
    }
  });

  function readDemoPostsRaw(id: string): Post[] {
    if (!browser) return [];
    try {
      const raw = sessionStorage.getItem(`lightframe_demo_posts_${id}`);
      return raw ? (JSON.parse(raw) as Post[]) : [];
    } catch {
      return [];
    }
  }

  /** Le layout du site ne fournit un rôle que si une base est branchée ; sans base, c'est la démo. */
  let hasBackend = $derived(page.data.siteRole != null);

  async function fetchRows<T>(url: string, key: 'artworks' | 'posts'): Promise<T[]> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url} : ${res.status}`);
    const rows = ((await res.json()) as Record<string, unknown>)[key];
    if (!Array.isArray(rows)) throw new Error(`${url} : réponse inattendue`);
    return rows as T[];
  }

  // Load searchable entities (artworks + posts) when the palette opens on a site.
  $effect(() => {
    if (!ui.commandPaletteOpen || !siteId) return;
    if (!galleryActive) artworks = [];
    if (!hasBackend) {
      if (galleryActive) artworks = readDemoArtworks(siteId);
      posts = readDemoPostsRaw(siteId);
      return;
    }
    // Sans ces listes, la palette garde la navigation et la création, et le signale.
    loadFailed = false;
    const fail = () => (loadFailed = true);
    if (galleryActive) {
      void fetchRows<Artwork>(`/api/sites/${siteId}/artworks`, 'artworks')
        .then((rows) => (artworks = rows))
        .catch(fail);
    }
    void fetchRows<Post>(`/api/sites/${siteId}/posts`, 'posts')
      .then((rows) => (posts = rows))
      .catch(fail);
  });

  // Global keyboard listener (open + close).
  $effect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        if (!isAdminChromePath(window.location.pathname)) return;
        e.preventDefault();
        ui.toggleCommandPalette();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  function onInputKey(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      activeIndex = (activeIndex + 1) % Math.max(1, filtered.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      activeIndex = (activeIndex - 1 + filtered.length) % Math.max(1, filtered.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      void filtered[activeIndex]?.run();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  }

  function flatIndex(groupName: string, itemId: string): number {
    return filtered.findIndex((c) => c.id === itemId && c.group === groupName);
  }
</script>

{#if ui.commandPaletteOpen}
  <div
    class="cmdk-backdrop"
    role="presentation"
    onclick={(e) => {
      if (e.target === e.currentTarget) close();
    }}
    onkeydown={(e) => e.key === 'Escape' && close()}
  >
    <div class="cmdk-panel" role="dialog" tabindex="-1" aria-modal="true" aria-label={m.cmd_aria()}>
      <div class="cmdk-search">
        <Search size={18} />
        <input
          bind:this={inputEl}
          bind:value={query}
          onkeydown={onInputKey}
          type="text"
          class="cmdk-input"
          placeholder={m.cmd_placeholder()}
          autocomplete="off"
          spellcheck="false"
        />
        <kbd class="cmdk-esc">esc</kbd>
      </div>

      <div class="cmdk-results">
        {#if loadFailed}
          <div class="cmdk-warning" role="status">{m.cmd_content_unavailable()}</div>
        {/if}
        {#if filtered.length === 0}
          <div class="cmdk-empty">{m.cmd_no_results({ query })}</div>
        {:else}
          {#each groups as group (group.name)}
            <div class="cmdk-group">
              <div class="cmdk-group-label">{groupLabel(group.name)}</div>
              {#each group.items as cmd (cmd.id)}
                {@const idx = flatIndex(group.name, cmd.id)}
                <button
                  type="button"
                  class="cmdk-item"
                  class:active={idx === activeIndex}
                  onmouseenter={() => (activeIndex = idx)}
                  onclick={() => void cmd.run()}
                >
                  <span class="cmdk-item-icon"><cmd.icon size={17} /></span>
                  <span class="cmdk-item-label">{cmd.label}</span>
                  {#if cmd.sublabel}
                    <span class="cmdk-item-sub">{cmd.sublabel}</span>
                  {/if}
                  {#if idx === activeIndex}
                    <span class="cmdk-enter"><CornerDownLeft size={14} /></span>
                  {/if}
                </button>
              {/each}
            </div>
          {/each}
        {/if}
      </div>
    </div>
  </div>
{/if}

<style>
  .cmdk-backdrop {
    position: fixed;
    inset: 0;
    z-index: var(--z-modal);
    background: rgba(10, 12, 16, 0.32);
    display: flex;
    align-items: flex-start;
    justify-content: center;
    padding: 12vh 16px 16px;
    animation: fadeIn 120ms ease;
  }

  .cmdk-panel {
    width: 100%;
    max-width: 600px;
    background: var(--glass-bg-active);
    border: 1px solid var(--glass-border);
    border-radius: var(--radius-2xl);
    box-shadow: var(--shadow-xl), inset 0 1px 0 var(--glass-highlight);
    overflow: hidden;
    animation: scaleIn 140ms cubic-bezier(0.16, 1, 0.3, 1);
    -webkit-backdrop-filter: blur(40px) saturate(190%);
    backdrop-filter: blur(40px) saturate(190%);
  }

  .cmdk-search {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 16px 18px;
    border-bottom: 1px solid var(--color-border);
    color: var(--color-text-muted);
  }

  .cmdk-input {
    flex: 1;
    background: none;
    border: none;
    outline: none;
    font-size: 16px;
    color: var(--color-text-primary);
    font-family: var(--font-sans);
  }

  .cmdk-input::placeholder {
    color: var(--color-text-muted);
  }

  .cmdk-esc {
    font-size: 11px;
    font-weight: 600;
    color: var(--color-text-muted);
    background: var(--color-bg-tertiary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    padding: 2px 7px;
    font-family: var(--font-sans);
  }

  .cmdk-results {
    max-height: 56vh;
    overflow-y: auto;
    padding: 8px;
  }

  .cmdk-warning {
    padding: 8px 12px;
    color: var(--color-text-muted);
    font-size: 12px;
  }

  .cmdk-empty {
    padding: 32px 16px;
    text-align: center;
    color: var(--color-text-muted);
    font-size: 14px;
  }

  .cmdk-group {
    margin-bottom: 4px;
  }

  .cmdk-group-label {
    padding: 8px 12px 4px;
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--color-text-muted);
  }

  .cmdk-item {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 12px;
    border: none;
    background: transparent;
    border-radius: var(--radius-md);
    cursor: pointer;
    text-align: left;
    color: var(--color-text-secondary);
    transition: none;
  }

  .cmdk-item.active {
    background: var(--color-primary-50);
    color: var(--color-primary);
  }

  .cmdk-item-icon {
    display: flex;
    flex-shrink: 0;
  }

  .cmdk-item-label {
    flex: 1;
    font-size: 14px;
    font-weight: 500;
    color: var(--color-text-primary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .cmdk-item-sub {
    font-size: 12px;
    color: var(--color-text-muted);
    flex-shrink: 0;
  }

  .cmdk-item.active .cmdk-item-label {
    color: var(--color-primary);
  }

  .cmdk-enter {
    display: flex;
    color: var(--color-primary);
    opacity: 0.8;
  }

  @keyframes fadeIn {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  @keyframes scaleIn {
    from {
      opacity: 0;
      transform: translateY(-8px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }
</style>
