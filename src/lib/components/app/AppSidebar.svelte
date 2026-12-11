<!--
  LIGHTFRAME - App Sidebar
  WordPress-style admin sidebar with expandable sections
-->
<script lang="ts">
  import { getContext } from 'svelte';
  import { match } from '$app/paths';
  import { afterNavigate, beforeNavigate, goto, preloadCode, preloadData } from '$app/navigation';
  import { navigating, page } from '$app/state';
  import {
    LayoutDashboard,
    FileText,
    Image,
    Settings,
    Users,
    ChevronDown,
    ChevronRight,
    ChevronLeft,
    LogOut,
    PanelLeft,
    ExternalLink,
    Palette,
    Layers,
    Layout,
    Zap,
    Inbox,
    MessageSquare,
    BarChart3,
    Gauge,
    ShieldCheck,
    TriangleAlert,
    Archive,
    Languages,
    Search,
    PlugsConnected,
    Puzzle,
    Globe,
    ChevronUp,
    Eye,
    EyeOff
  } from '#lib/components/icons.js';
  import { untrack } from 'svelte';
  import { ALWAYS_SHOWN, orderSections, visibleSections, type SidebarPreferences } from '#lib/utils/user-preferences.js';
  import { signOut } from '#lib/auth-client.js';
  import type { ExtensionId } from '#lib/extensions/index.js';
  import { linkedScreenSlug, type LinkedScreen } from '#lib/extensions/linked-screens.js';
  import type { SidebarCollection } from '#lib/utils/collections.js';
  import { roleAtLeast, type SiteRole } from '#lib/utils/site-roles.js';
  import { extensionAdmin } from '#lib/extensions/admin.js';
  import { hiddenSidebarExtensions, sidebarExtensions, sidebarLinkedScreens } from '#lib/extensions/sidebar.js';
  import { ui } from '#lib/stores/ui.svelte.js';
  import { hasAvailableAdminUpdate, needsManualUpdateAttention } from '#lib/utils/manual-update.js';
  import { m } from '#lib/paraglide/messages.js';

  type AppUser = { id: string; email: string; name?: string | null };

  type AppAuthContext = {
    session: { user: AppUser } | null;
    user: AppUser | null;
    ready: boolean;
  };

  let {
    siteName = m.nav_my_site(),
    siteSlug = '',
    siteId = '',
    monoSite = false,
    extensions = [],
    hiddenExtensions = [],
    linkedScreens = [],
    sidebarCollections = [],
    siteRole = null,
    collapsed = false,
    mobileOpen = false,
    preferences = { order: [], hidden: [] },
    oncollapse
  }: {
    siteName?: string;
    siteSlug?: string;
    siteId?: string;
    /** Instance dédiée : pas de lien « Tous les sites ». */
    monoSite?: boolean;
    /** Extensions actives : chacune a son sous-menu dans « Extensions », le reste du menu ne bouge pas. */
    extensions?: ExtensionId[];
    /** Extensions actives retirées de la barre latérale : leurs écrans s'ouvrent depuis la page Extensions. */
    hiddenExtensions?: ExtensionId[];
    /** Écrans servis par un autre Worker sur le même hôte : liens de la rubrique « Extensions », sauf ceux qui en sont retirés. */
    linkedScreens?: LinkedScreen[];
    /** Collections épinglées dans le menu (niveau 1 : écrans métier instantanés sans redéploiement). */
    sidebarCollections?: SidebarCollection[];
    /** Rôle sur le site ; `null` en mode démo sans base, où tout le menu est montré. */
    siteRole?: SiteRole | null;
    collapsed?: boolean;
    /** Sur mobile, la barre est un tiroir hors écran tant qu'elle n'est pas ouverte. */
    mobileOpen?: boolean;
    /** Menu personnalisé par le compte : ordre et rubriques masquées. */
    preferences?: SidebarPreferences;
    oncollapse?: () => void;
  } = $props();

  /** Préférences en cours : lues une fois, puis modifiées ici et enregistrées sur le compte. */
  let menuPrefs = $state<SidebarPreferences>(untrack(() => ({ order: [...preferences.order], hidden: [...preferences.hidden] })));
  let customizing = $state(false);
  let savingMenu = $state(false);
  let menuError = $state('');

  const auth = getContext<AppAuthContext | undefined>('lightframe-app-auth');

  let basePath = $derived(
    monoSite ? '/admin' : siteId ? `/app/sites/${siteId}` : '/app'
  );
  let actualPath = $derived(
    monoSite
      ? page.url.pathname.replace(/^\/app\/sites\/[^/]+/, '/admin')
      : page.url.pathname
  );
  /** Destination en cours de clic/navigation : active la rubrique sans attendre la réponse serveur. */
  let pendingHref = $state<string | null>(null);
  let currentPath = $derived(pendingHref ? pendingHref.split('?')[0] : actualPath);
  let currentSearch = $derived(
    pendingHref ? (pendingHref.includes('?') ? `?${pendingHref.split('?')[1]}` : '') : page.url.search
  );
  let currentFullHref = $derived(`${currentPath}${currentSearch}`);

  let lastWarmedHref = '';
  let lastWarmedAt = 0;
  let optimisticResetTimer: ReturnType<typeof setTimeout> | null = null;
  const preloadedCodeHrefs = new Set<string>();

  function warmRoute(href: string | null | undefined) {
    if (!href || !href.startsWith('/') || href === currentFullHref) return;
    const now = Date.now();
    if (href === lastWarmedHref && now - lastWarmedAt < 3000) return;
    lastWarmedHref = href;
    lastWarmedAt = now;
    void preloadData(href);
  }

  function startOptimisticNav(href: string) {
    if (!href.startsWith('/') || href === currentFullHref) return;
    pendingHref = href;
    if (optimisticResetTimer) clearTimeout(optimisticResetTimer);
    // Si l'utilisateur relâche le clic hors du bouton (navigation jamais lancée), on rétablit l'état réel.
    optimisticResetTimer = setTimeout(() => {
      if (!navigating.to) pendingHref = null;
      optimisticResetTimer = null;
    }, 350);
  }

  function navAnchorOf(target: EventTarget | null): HTMLAnchorElement | null {
    if (!(target instanceof Element)) return null;
    const anchor = target.closest('a[href]');
    if (!(anchor instanceof HTMLAnchorElement)) return null;
    if (anchor.hasAttribute('data-sveltekit-reload')) return null;
    return anchor;
  }

  function onNavPointerOver(event: PointerEvent) {
    if (event.pointerType !== 'mouse') return;
    const anchor = navAnchorOf(event.target);
    if (anchor) warmRoute(anchor.getAttribute('href'));
  }

  function onNavFocusIn(event: FocusEvent) {
    const anchor = navAnchorOf(event.target);
    if (anchor) warmRoute(anchor.getAttribute('href'));
  }

  function onNavPointerDown(event: PointerEvent) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const anchor = navAnchorOf(event.target);
    const href = anchor?.getAttribute('href');
    if (!href) return;
    warmRoute(href);
    startOptimisticNav(href);
  }

  beforeNavigate((nav) => {
    if (nav.willUnload || !nav.to?.url) return;
    const nextPath = monoSite
      ? nav.to.url.pathname.replace(/^\/app\/sites\/[^/]+/, '/admin')
      : nav.to.url.pathname;
    pendingHref = `${nextPath}${nav.to.url.search}`;
    if (optimisticResetTimer) {
      clearTimeout(optimisticResetTimer);
      optimisticResetTimer = null;
    }
  });

  afterNavigate(() => {
    pendingHref = null;
    if (optimisticResetTimer) {
      clearTimeout(optimisticResetTimer);
      optimisticResetTimer = null;
    }
  });

  type IconComp = typeof LayoutDashboard;

  type NavChild = {
    label: string;
    href: string;
    /** How to detect active route (default: prefix match) */
    active?: 'default' | 'blog-list' | 'off' | 'exact';
    /** Page servie hors de cette application : le lien recharge tout au lieu de naviguer côté client. */
    reload?: boolean;
  };

  /** Sous-menu dépliable à l'intérieur d'une rubrique (une extension installée). */
  type NavGroup = {
    id: string;
    label: string;
    icon: IconComp;
    children: NavChild[];
  };

  type NavSection = {
    id: string;
    label: string;
    icon: IconComp;
    href?: string;
    children?: NavChild[];
    groups?: NavGroup[];
    /** Pages de la rubrique sans lien dans le menu : elles la gardent en cours quand on y est. */
    unlisted?: NavChild[];
  };

  function extensionNavGroups(ids: readonly ExtensionId[]): NavGroup[] {
    return extensionAdmin(ids).nav.map((section) => ({
      ...section,
      children: section.children.map((child) => ({
        label: child.label,
        href: `${basePath}${child.path}`,
        active: child.active
      }))
    }));
  }

  let extensionGroups: NavGroup[] = $derived(extensionNavGroups(sidebarExtensions(extensions, hiddenExtensions)));
  let unlistedExtensionPages: NavChild[] = $derived(
    extensionNavGroups(hiddenSidebarExtensions(extensions, hiddenExtensions)).flatMap((group) => group.children)
  );

  let sections: NavSection[] = $derived([
    {
      id: 'dashboard',
      label: m.nav_dashboard(),
      icon: LayoutDashboard,
      href: basePath
    },
    {
      id: 'posts',
      label: m.nav_posts(),
      icon: FileText,
      children: [
        { label: m.nav_all_posts(), href: `${basePath}/blog`, active: 'blog-list' },
        { label: m.nav_add_new(), href: `${basePath}/blog`, active: 'off' },
        { label: m.nav_categories(), href: `${basePath}/blog/categories` },
        { label: m.nav_tags(), href: `${basePath}/blog/tags` }
      ]
    },
    ...(siteRole === null || roleAtLeast(siteRole, 'editor')
      ? [{ id: 'comments', label: m.nav_comments(), icon: MessageSquare, href: `${basePath}/comments` }]
      : []),
    {
      id: 'inquiries',
      label: m.nav_inquiries(),
      icon: Inbox,
      children: [{ label: m.nav_all_inquiries(), href: `${basePath}/inquiries`, active: 'default' }]
    },
    {
      id: 'statistics',
      label: m.nav_statistics(),
      icon: BarChart3,
      children: [{ label: m.nav_overview(), href: `${basePath}/statistics`, active: 'default' }]
    },
    {
      id: 'speed',
      label: m.nav_speed(),
      icon: Gauge,
      href: `${basePath}/speed`
    },
    ...(siteRole === null || roleAtLeast(siteRole, 'admin')
      ? [
          { id: 'security', label: m.nav_security(), icon: ShieldCheck, href: `${basePath}/security` },
          { id: 'errors', label: m.nav_errors(), icon: TriangleAlert, href: `${basePath}/errors` }
        ]
      : []),
    ...(siteRole === null || siteRole === 'owner'
      ? [{ id: 'backups', label: m.nav_backups(), icon: Archive, href: `${basePath}/backups` }]
      : []),
    ...(monoSite && (siteRole === null || siteRole === 'owner')
      ? [{ id: 'domain', label: m.nav_domain(), icon: Globe, href: `${basePath}/domain` }]
      : []),
    {
      id: 'seo',
      label: m.nav_seo(),
      icon: Search,
      href: `${basePath}/seo`
    },
    ...(siteRole === null || roleAtLeast(siteRole, 'editor')
      ? [{ id: 'translations', label: m.nav_translations(), icon: Languages, href: `${basePath}/translations` }]
      : []),
    {
      id: 'media',
      label: m.nav_media(),
      icon: Image,
      children: [
        { label: m.nav_library(), href: `${basePath}/media` },
        { label: m.nav_add_new(), href: `${basePath}/media` }
      ]
    },
    {
      id: 'pages',
      label: m.nav_pages(),
      icon: Layout,
      children: [
        { label: m.nav_all_pages(), href: `${basePath}/pages` },
        { label: m.nav_add_new(), href: `${basePath}/editor` }
      ]
    },
    {
      id: 'collections',
      label: m.nav_collections(),
      icon: Layers,
      children: [
        { label: m.nav_all_collections(), href: `${basePath}/collections`, active: 'exact' },
        ...sidebarCollections.map((col) => ({
          label: col.name,
          href: `${basePath}/collections?collection=${encodeURIComponent(col.slug)}`,
          active: 'exact' as const
        }))
      ]
    },
    {
      id: 'appearance',
      label: m.nav_appearance(),
      icon: Palette,
      children: [
        { label: m.nav_themes(), href: `${basePath}/appearance` },
        { label: m.nav_global_styles(), href: `${basePath}/styles` },
        { label: m.nav_menus(), href: `${basePath}/menus` }
      ]
    },
    {
      id: 'extensions',
      label: m.nav_extensions(),
      icon: Puzzle,
      children: [
        { label: m.nav_manage_extensions(), href: `${basePath}/extensions`, active: 'exact' },
        ...(siteRole === null || roleAtLeast(siteRole, 'admin')
          ? [{ label: m.nav_add_extension(), href: `${basePath}/extensions/add` }]
          : []),
        // Ouvert dans la coque LightFrame pour conserver une seule sidebar et la barre IA flottante en bas.
        ...sidebarLinkedScreens(linkedScreens).map((screen) => ({
          label: screen.label,
          href: `${basePath}/extension/${linkedScreenSlug(screen, linkedScreens)}`,
          active: 'exact' as const
        }))
      ],
      groups: extensionGroups,
      unlisted: unlistedExtensionPages
    },
    // Chaque membre connecte ses propres assistants : ils agissent avec son rôle.
    { id: 'connect', label: m.nav_connect_ai(), icon: PlugsConnected, href: `${basePath}/connect` },
    ...(siteRole === null || roleAtLeast(siteRole, 'admin')
      ? [{ id: 'connectors', label: m.nav_connectors(), icon: Globe, href: `${basePath}/connectors` }]
      : []),
    {
      id: 'users',
      label: m.nav_users(),
      icon: Users,
      children: [
        ...(siteRole === null || roleAtLeast(siteRole, 'admin')
          ? [{ label: m.nav_all_users(), href: `${basePath}/users` }]
          : []),
        { label: m.nav_profile(), href: `${basePath}/profile` }
      ]
    },
    ...(siteRole === null || roleAtLeast(siteRole, 'admin')
      ? [
          {
            id: 'tools',
            label: m.nav_tools(),
            icon: Zap,
            children: [
              { label: m.nav_import(), href: `${basePath}/tools/import` },
              { label: m.nav_export(), href: `${basePath}/tools/export` }
            ]
          }
        ]
      : []),
    ...(siteRole === null || roleAtLeast(siteRole, 'admin')
      ? [
          {
            id: 'settings',
            label: m.nav_settings(),
            icon: Settings,
            children: [
              { label: m.nav_general(), href: `${basePath}/settings`, active: 'exact' as const },
              { label: m.nav_seo(), href: `${basePath}/seo` },
              ...(monoSite && (siteRole === null || siteRole === 'owner') ? [{ label: m.nav_email(), href: `${basePath}/settings/email` }] : [])
            ]
          }
        ]
      : [])
  ]);

  let shownSections = $derived(visibleSections(sections, menuPrefs));
  let editableSections = $derived(orderSections(sections, menuPrefs));

  function moveSection(id: string, delta: -1 | 1) {
    const order = editableSections.map((section) => section.id);
    const from = order.indexOf(id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= order.length) return;
    [order[from], order[to]] = [order[to], order[from]];
    menuPrefs = { ...menuPrefs, order };
  }

  function toggleHidden(id: string) {
    if (id === ALWAYS_SHOWN) return;
    const hidden = menuPrefs.hidden.includes(id) ? menuPrefs.hidden.filter((entry) => entry !== id) : [...menuPrefs.hidden, id];
    menuPrefs = { ...menuPrefs, hidden };
  }

  async function saveMenu() {
    savingMenu = true;
    menuError = '';
    try {
      const res = await fetch('/api/preferences', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ key: 'sidebar', value: menuPrefs })
      });
      if (!res.ok) throw new Error();
      customizing = false;
    } catch {
      menuError = m.nav_menu_save_failed();
    } finally {
      savingMenu = false;
    }
  }

  function resetMenu() {
    menuPrefs = { order: [], hidden: [] };
  }

  function isActive(href: string): boolean {
    if (href === '/app' || href === '/app/') {
      return currentPath === '/app' || currentPath === '/app/';
    }
    if (href === basePath) {
      return currentPath === basePath;
    }
    return currentPath === href || currentPath.startsWith(`${href}/`);
  }

  function isBlogListOrPostPath(): boolean {
    const list = `${basePath}/blog`;
    if (currentPath === list) return true;
    if (!currentPath.startsWith(`${list}/`)) return false;
    const first = currentPath.slice(list.length + 1).split('/')[0];
    return first !== 'categories' && first !== 'tags';
  }

  function isChildActive(child: NavChild): boolean {
    const mode = child.active ?? 'default';
    if (mode === 'off') return false;
    if (mode === 'blog-list') return isBlogListOrPostPath();
    if (mode === 'exact') {
      const h = child.href;
      if (h.includes('?')) {
        return `${currentPath}${currentSearch}` === h;
      }
      return currentPath === h || currentPath === `${h}/`;
    }
    return isActive(child.href);
  }

  /** Un lien plus précis du même sous-menu l'emporte : « Ajouter » seul actif sur `/artworks/new`. */
  function isLinkActive(child: NavChild, siblings: readonly NavChild[]): boolean {
    if (!isChildActive(child)) return false;
    return !siblings.some(
      (other) => other.href.length > child.href.length && other.href.startsWith(`${child.href}/`) && isChildActive(other)
    );
  }

  function groupActive(group: NavGroup): boolean {
    return group.children.some((c) => isChildActive(c));
  }

  function sectionActive(section: NavSection): boolean {
    if (section.href) return isActive(section.href);
    return (
      (section.children?.some((c) => isChildActive(c)) ?? false) ||
      (section.groups?.some(groupActive) ?? false) ||
      (section.unlisted?.some((c) => isChildActive(c)) ?? false)
    );
  }

  /** Une entrée par page : deux libellés vers la même adresse n'en font qu'un. */
  function distinctChildren(section: NavSection): NavChild[] {
    const seen = new Set<string>();
    return (section.children ?? []).filter((child) => {
      if (seen.has(child.href)) return false;
      seen.add(child.href);
      return true;
    });
  }

  /** `undefined` = follow route auto-expand; `true`/`false` = manual */
  let sectionOpenOverride = $state<Record<string, boolean | undefined>>({});

  $effect(() => {
    if (!monoSite || !siteId) return;
    document.documentElement.dataset.lfSiteId = siteId;
    return () => {
      delete document.documentElement.dataset.lfSiteId;
    };
  });

  $effect(() => {
    void currentPath;
    sectionOpenOverride = {};
  });

  // Précharge en tâche de fond les modules JS des rubriques visibles (zéro requête serveur)
  // pour que chaque clic bascule sans attendre le téléchargement du bundle de l'écran cible.
  $effect(() => {
    const saveData =
      typeof navigator !== 'undefined' &&
      'connection' in navigator &&
      Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);
    if (saveData) return;

    const toPreload: string[] = [];
    const editorPath = `${basePath}/editor`;
    const collect = (href: string | undefined, reload?: boolean) => {
      if (!href || reload || !href.startsWith('/') || href === editorPath) return;
      const pathOnly = href.split('?')[0];
      if (!preloadedCodeHrefs.has(pathOnly)) {
        preloadedCodeHrefs.add(pathOnly);
        toPreload.push(pathOnly);
      }
    };

    for (const section of shownSections) {
      collect(section.href);
      for (const child of section.children ?? []) collect(child.href, child.reload);
      for (const group of section.groups ?? []) {
        for (const child of group.children) collect(child.href, child.reload);
      }
    }
    if (toPreload.length === 0) return;

    const run = () => {
      void Promise.all(
        toPreload.map(async (href) => {
          const matched = await match(href);
          if (matched) await preloadCode(matched.id);
        })
      );
    };
    const ric = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void });
    if (typeof ric.requestIdleCallback === 'function') {
      const id = ric.requestIdleCallback(run, { timeout: 600 });
      return () => ric.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(run, 120);
    return () => window.clearTimeout(timer);
  });

  /** Une rubrique se déplie quand on est dedans : son nom mène à sa page principale, il ne la replie pas. */
  function sectionIsExpanded(section: NavSection): boolean {
    return !collapsed && sectionActive(section);
  }

  /** Rubrique à plusieurs pages : elle a un sous-menu (déplié si elle est en cours, en panneau sinon). */
  function hasSubmenu(section: NavSection): boolean {
    return distinctChildren(section).length > 1 || Boolean(section.groups?.length);
  }

  /**
   * Panneau des sous-pages d'une rubrique fermée, façon WordPress : ouvert au survol de la souris
   * ou quand la rubrique prend le focus au clavier. En position fixe : la liste du menu défile et
   * couperait un panneau qui en dépasse.
   */
  let flyout = $state<{ id: string; top: number; left: number } | null>(null);
  /** Rubrique dont le panneau est ouvert : Échap lui rend le focus. */
  let flyoutAnchor: HTMLElement | null = null;
  /** Rubrique fermée par Échap : son panneau ne se rouvre pas tant que le focus ou la souris n'en sont pas sortis. */
  let dismissedId: string | null = null;
  let flyoutTimer: ReturnType<typeof setTimeout> | null = null;
  const FLYOUT_OPEN_MS = 90;
  const FLYOUT_CLOSE_MS = 180;
  const FLYOUT_ROW = 38;

  function showsFlyout(section: NavSection): boolean {
    return hasSubmenu(section) && (collapsed || !sectionIsExpanded(section));
  }

  function clearFlyoutTimer() {
    if (flyoutTimer) clearTimeout(flyoutTimer);
    flyoutTimer = null;
  }

  function openFlyout(section: NavSection, item: HTMLElement, delay: number) {
    if (!showsFlyout(section) || dismissedId === section.id) return;
    clearFlyoutTimer();
    flyoutTimer = setTimeout(() => {
      const rect = item.getBoundingClientRect();
      const rows = distinctChildren(section).length + (section.groups ?? []).reduce((sum, group) => sum + group.children.length + 1, 0);
      // Le panneau reste dans la fenêtre : il remonte s'il dépasserait en bas.
      const top = Math.max(8, Math.min(rect.top, window.innerHeight - rows * FLYOUT_ROW - 32));
      flyout = { id: section.id, top, left: rect.right };
      flyoutAnchor = item;
    }, delay);
  }

  function onWindowKeydown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !flyout) return;
    const anchor = flyoutAnchor;
    dismissedId = flyout.id;
    closeFlyout(0);
    anchor?.querySelector<HTMLElement>('a')?.focus();
  }

  function closeFlyout(delay: number) {
    clearFlyoutTimer();
    if (delay === 0) flyout = null;
    else flyoutTimer = setTimeout(() => (flyout = null), delay);
  }

  $effect(() => {
    void currentPath;
    void collapsed;
    closeFlyout(0);
    return clearFlyoutTimer;
  });

  function groupKey(section: NavSection, group: NavGroup): string {
    return `${section.id}:${group.id}`;
  }

  function groupIsExpanded(section: NavSection, group: NavGroup): boolean {
    const o = sectionOpenOverride[groupKey(section, group)];
    return o !== undefined ? o : groupActive(group);
  }

  function toggleGroup(section: NavSection, group: NavGroup) {
    const key = groupKey(section, group);
    sectionOpenOverride = { ...sectionOpenOverride, [key]: !groupIsExpanded(section, group) };
  }

  /** Page principale d'une rubrique : celle qu'ouvre un clic sur son nom. */
  function firstChildHref(section: NavSection): string {
    if (section.href) return section.href;
    return section.children?.[0]?.href ?? section.groups?.[0]?.children[0]?.href ?? basePath;
  }

  let userLabel = $derived(
    (() => {
      const u = auth?.user;
      if (!u) return 'Admin';
      const name = u.name;
      if (name && String(name).trim()) return String(name).trim();
      if (u.email) return u.email.split('@')[0] ?? 'Admin';
      return 'Admin';
    })()
  );

  let userEmail = $derived(auth?.user?.email ?? '');
  let hasExtensionUpdate = $derived(hasAvailableAdminUpdate(ui.adminUpdateSummary));
  let extensionUpdateNeedsAttention = $derived(needsManualUpdateAttention(ui.adminUpdateSummary));

  async function handleLogout() {
    await signOut();
    await goto('/admin');
  }
</script>

<svelte:window onkeydown={onWindowKeydown} />

<aside id="site-admin-sidebar" class="sidebar" class:collapsed class:mobile-open={mobileOpen}>
  <div class="sidebar-top">
    <button
      type="button"
      class="collapse-btn"
      onclick={() => oncollapse?.()}
      title={collapsed ? m.nav_expand() : m.nav_collapse()}
      aria-label={collapsed ? m.nav_expand() : m.nav_collapse()}
    >
      <PanelLeft size={18} />
    </button>
  </div>

  <div class="site-selector">
    {#if !monoSite}
      <a href="/app" class="site-back" title={m.nav_all_sites()}>
        <ChevronLeft size={16} aria-hidden="true" />
        {#if !collapsed}
          <span>{m.nav_all_sites()}</span>
        {/if}
      </a>
    {/if}
    {#if !collapsed}
      <div class="site-info">
        <div class="site-avatar">{siteName.charAt(0).toUpperCase()}</div>
        <div class="site-details">
          <span class="site-name-label">{siteName}</span>
          {#if siteSlug}
            <span class="site-slug">{monoSite ? siteSlug : `${siteSlug}.lightframe.io`}</span>
          {/if}
        </div>
      </div>
    {:else if !monoSite}
      <a href="/app" class="site-avatar-only" title={siteName}>
        {siteName.charAt(0).toUpperCase()}
      </a>
    {:else}
      <div class="site-avatar-only" title={siteName} aria-hidden="true">
        {siteName.charAt(0).toUpperCase()}
      </div>
    {/if}
  </div>

  {#if customizing && !collapsed}
    <div class="menu-editor">
      <p class="menu-editor-title">{m.nav_customize_title()}</p>
      <p class="menu-editor-help">{m.nav_customize_help()}</p>
      <ul class="menu-editor-list">
        {#each editableSections as section, index (section.id)}
          {@const hidden = section.id !== ALWAYS_SHOWN && menuPrefs.hidden.includes(section.id)}
          <li class="menu-editor-row" class:hidden-row={hidden}>
            <section.icon size={18} weight="duotone" aria-hidden="true" />
            <span class="menu-editor-label">{section.label}</span>
            <button type="button" class="menu-icon-btn" onclick={() => moveSection(section.id, -1)} disabled={index === 0} aria-label={m.nav_move_up({ name: section.label })}>
              <ChevronUp size={14} />
            </button>
            <button type="button" class="menu-icon-btn" onclick={() => moveSection(section.id, 1)} disabled={index === editableSections.length - 1} aria-label={m.nav_move_down({ name: section.label })}>
              <ChevronDown size={14} />
            </button>
            <button
              type="button"
              class="menu-icon-btn"
              onclick={() => toggleHidden(section.id)}
              disabled={section.id === ALWAYS_SHOWN}
              aria-pressed={!hidden}
              aria-label={hidden ? m.nav_show({ name: section.label }) : m.nav_hide({ name: section.label })}
            >
              {#if hidden}<EyeOff size={14} />{:else}<Eye size={14} />{/if}
            </button>
          </li>
        {/each}
      </ul>
      {#if menuError}<p class="menu-editor-error" role="alert">{menuError}</p>{/if}
      <div class="menu-editor-actions">
        <button type="button" class="menu-text-btn" onclick={resetMenu} disabled={savingMenu}>{m.nav_menu_reset()}</button>
        <button type="button" class="menu-save-btn" onclick={saveMenu} disabled={savingMenu}>{m.nav_menu_done()}</button>
      </div>
    </div>
  {:else}
  <nav
    class="sidebar-nav"
    aria-label={m.nav_aria()}
    onpointerover={onNavPointerOver}
    onfocusin={onNavFocusIn}
    onpointerdown={onNavPointerDown}
  >
    <ul class="nav-root">
      {#each shownSections as section (section.id)}
        {@const links = distinctChildren(section)}
        {@const singleHref = section.href ?? (links.length === 1 ? links[0].href : null)}
        {@const singleActive = section.href ? isActive(section.href) : links.length === 1 && isChildActive(links[0])}
        <li
          class="nav-section-item"
          onpointerenter={(event) => event.pointerType === 'mouse' && openFlyout(section, event.currentTarget, FLYOUT_OPEN_MS)}
          onpointerleave={(event) => {
            if (event.pointerType !== 'mouse') return;
            dismissedId = null;
            closeFlyout(FLYOUT_CLOSE_MS);
          }}
          onfocusin={(event) => {
            // Au clavier seulement : un appui du doigt donne aussi le focus, juste avant d'ouvrir la page.
            if (event.target instanceof HTMLElement && event.target.matches(':focus-visible')) openFlyout(section, event.currentTarget, 0);
          }}
          onfocusout={(event) => {
            if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
            dismissedId = null;
            closeFlyout(0);
          }}
        >
          {#if collapsed}
            <a
              href={firstChildHref(section)}
              class="nav-collapsed-icon"
              class:active={sectionActive(section)}
              title={section.label}
              data-sveltekit-preload-data="hover"
            >
              <section.icon size={20} weight={sectionActive(section) ? 'fill' : 'duotone'} aria-hidden="true" />
              {#if section.id === 'extensions' && hasExtensionUpdate}
                <span
                  class="nav-update-dot nav-update-dot-collapsed"
                  class:is-attention={extensionUpdateNeedsAttention}
                  aria-hidden="true"
                ></span>
                <span class="sr-only">
                  {ui.adminUpdateSummary?.activeRun
                    ? m.top_manual_update_running()
                    : m.top_manual_update_available({ version: ui.adminUpdateSummary?.latest?.version ?? '' })}
                </span>
              {/if}
            </a>
          {:else if links.length > 1 || section.groups?.length}
            {@const expanded = sectionIsExpanded(section)}
            <!-- Un clic ouvre la page principale de la rubrique ; ses sous-pages se déplient alors dessous. -->
            <a
              href={firstChildHref(section)}
              class="section-header"
              class:active={sectionActive(section)}
              aria-expanded={expanded || flyout?.id === section.id}
              data-sveltekit-preload-data="hover"
            >
              <span class="section-header-left">
                <section.icon size={20} weight={sectionActive(section) ? 'fill' : 'duotone'} aria-hidden="true" />
                <span class="section-header-label">{section.label}</span>
                {#if section.id === 'extensions' && hasExtensionUpdate}
                  <span
                    class="nav-update-dot"
                    class:is-attention={extensionUpdateNeedsAttention}
                    aria-hidden="true"
                  ></span>
                  <span class="sr-only">
                    {ui.adminUpdateSummary?.activeRun
                      ? m.top_manual_update_running()
                      : m.top_manual_update_available({ version: ui.adminUpdateSummary?.latest?.version ?? '' })}
                  </span>
                {/if}
              </span>
              <!-- Petite flèche : la rubrique a des sous-pages (au survol si elle est fermée, dessous si elle est ouverte). -->
              <span class="submenu-arrow" class:submenu-arrow-open={expanded}>
                <ChevronRight size={12} weight="bold" aria-hidden="true" />
              </span>
            </a>
            <div class="submenu-wrap" class:expanded inert={!expanded}>
              <div class="submenu-inner">
                <ul class="submenu-list">
                  {#each links as child (section.id + ':' + child.href + ':' + child.label)}
                    <li>
                      <a
                        href={child.href}
                        class="submenu-link"
                        class:active={isLinkActive(child, links)}
                        data-sveltekit-preload-data={child.reload ? 'off' : 'hover'}
                        data-sveltekit-reload={child.reload ? '' : undefined}
                      >
                        {child.label}
                      </a>
                    </li>
                  {/each}
                  {#each section.groups ?? [] as group (group.id)}
                    {@const groupOpen = groupIsExpanded(section, group)}
                    <li>
                      <button
                        type="button"
                        class="submenu-link submenu-group"
                        class:active={groupActive(group)}
                        onclick={() => toggleGroup(section, group)}
                        aria-expanded={groupOpen}
                      >
                        <span class="submenu-group-label">
                          <group.icon size={16} weight={groupActive(group) ? 'fill' : 'duotone'} aria-hidden="true" />
                          {group.label}
                        </span>
                        <span class="chevron-wrap" class:chevron-open={groupOpen}>
                          <ChevronDown size={16} aria-hidden="true" />
                        </span>
                      </button>
                      <div class="submenu-wrap" class:expanded={groupOpen}>
                        <div class="submenu-inner">
                          <ul class="submenu-list nested">
                            {#each group.children as child (group.id + ':' + child.href + ':' + child.label)}
                              <li>
                                <a
                                  href={child.href}
                                  class="submenu-link"
                                  class:active={isLinkActive(child, group.children)}
                                  data-sveltekit-preload-data="hover"
                                >
                                  {child.label}
                                </a>
                              </li>
                            {/each}
                          </ul>
                        </div>
                      </div>
                    </li>
                  {/each}
                </ul>
              </div>
            </div>
          {:else if singleHref}
            <a
              href={singleHref}
              class="section-single"
              class:active={singleActive}
              data-sveltekit-preload-data="hover"
            >
              <section.icon size={20} weight={singleActive ? 'fill' : 'duotone'} aria-hidden="true" />
              <span class="section-single-label">{section.label}</span>
            </a>
          {/if}
          {#if flyout?.id === section.id}
            <div class="flyout" style="top: {flyout.top}px; left: {flyout.left}px" role="group" aria-label={section.label}>
              {#if collapsed}<p class="flyout-title">{section.label}</p>{/if}
              <ul class="flyout-list">
                {#each links as child (child.href)}
                  <li>
                    <a
                      href={child.href}
                      class="flyout-link"
                      class:active={isLinkActive(child, links)}
                      data-sveltekit-preload-data={child.reload ? 'off' : 'hover'}
                      data-sveltekit-reload={child.reload ? '' : undefined}
                    >
                      {child.label}
                    </a>
                  </li>
                {/each}
                {#each section.groups ?? [] as group (group.id)}
                  <li class="flyout-group">
                    <span class="flyout-group-label">
                      <group.icon size={15} weight="duotone" aria-hidden="true" />
                      {group.label}
                    </span>
                    <ul class="flyout-list">
                      {#each group.children as child (group.id + ':' + child.href + ':' + child.label)}
                        <li>
                          <a
                            href={child.href}
                            class="flyout-link nested"
                            class:active={isLinkActive(child, group.children)}
                            data-sveltekit-preload-data="hover"
                          >
                            {child.label}
                          </a>
                        </li>
                      {/each}
                    </ul>
                  </li>
                {/each}
              </ul>
            </div>
          {/if}
        </li>
      {/each}
    </ul>
    {#if !collapsed}
      <button type="button" class="menu-customize" onclick={() => (customizing = true)}>{m.nav_customize()}</button>
    {/if}
  </nav>
  {/if}

  {#if !collapsed}
    <div class="builder-block">
      <a href="{basePath}/editor" class="builder-link" data-sveltekit-preload-data="hover">
        <Palette size={20} weight="duotone" aria-hidden="true" />
        <span>{m.nav_open_builder()}</span>
        <ExternalLink size={14} class="builder-external" aria-hidden="true" />
      </a>
    </div>
  {:else}
    <div class="builder-block collapsed">
      <a
        href="{basePath}/editor"
        class="builder-link-icon"
        title={m.nav_open_builder()}
        data-sveltekit-preload-data="hover"
      >
        <Palette size={20} aria-hidden="true" />
      </a>
    </div>
  {/if}

  <div class="sidebar-footer">
    <div class="user-section">
      <div class="user-avatar" aria-hidden="true">
        {userLabel.charAt(0).toUpperCase()}
      </div>
      {#if !collapsed}
        <div class="user-info">
          <span class="user-name">{userLabel}</span>
          {#if userEmail}
            <span class="user-email">{userEmail}</span>
          {/if}
        </div>
        <button
          type="button"
          class="user-menu-btn"
          title={m.nav_sign_out()}
          aria-label={m.nav_sign_out()}
          onclick={() => void handleLogout()}
        >
          <LogOut size={16} aria-hidden="true" />
        </button>
      {:else}
        <button
          type="button"
          class="user-menu-btn user-menu-btn-solo"
          title={m.nav_sign_out()}
          aria-label={m.nav_sign_out()}
          onclick={() => void handleLogout()}
        >
          <LogOut size={16} aria-hidden="true" />
        </button>
      {/if}
    </div>
  </div>
</aside>

<style>
  .sidebar {
    position: sticky;
    top: 12px;
    width: 260px;
    height: calc(100vh - 24px);
    margin: 12px 0 12px 12px;
    display: flex;
    flex-direction: column;
    background: var(--glass-bg);
    border: 1px solid var(--glass-border);
    border-radius: 26px;
    box-shadow:
      var(--glass-shadow),
      inset 0 1px 0 var(--glass-highlight);
    transition: width var(--transition-smooth);
    overflow: hidden;
    flex-shrink: 0;
    z-index: var(--z-sticky);
  }

  /* Blur lives on a pseudo-element: backdrop-filter on .sidebar itself would trap its position: fixed children. */
  .sidebar::before {
    content: '';
    position: absolute;
    inset: 0;
    z-index: -1;
    border-radius: inherit;
    pointer-events: none;
    -webkit-backdrop-filter: blur(var(--glass-blur)) saturate(180%);
    backdrop-filter: blur(var(--glass-blur)) saturate(180%);
  }

  .sidebar.collapsed {
    width: 68px;
  }

  .sidebar-top {
    display: flex;
    justify-content: flex-end;
    padding: 12px 12px 0;
    min-height: 44px;
  }

  .collapsed .sidebar-top {
    justify-content: center;
    padding: 12px 8px 0;
  }

  .collapse-btn {
    width: 32px;
    height: 32px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: transparent;
    border: none;
    border-radius: var(--radius-md);
    color: var(--color-text-muted);
    cursor: pointer;
    transition: all var(--transition-fast);
  }

  .collapse-btn:hover {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .site-selector {
    padding: 4px 16px 12px;
  }

  .site-back {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    font-weight: 500;
    color: var(--color-text-muted);
    text-decoration: none;
    margin-bottom: 10px;
    transition: color var(--transition-fast);
  }

  .site-back:hover {
    color: var(--color-primary);
  }

  .collapsed .site-back {
    justify-content: center;
    margin-bottom: 8px;
  }

  .collapsed .site-back span {
    display: none;
  }

  .site-info {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .site-avatar,
  .site-avatar-only {
    width: 36px;
    height: 36px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--puff-orange);
    color: var(--puff-orange-ink);
    font-weight: 700;
    font-size: 14px;
    border-radius: var(--radius-md);
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.6),
      0 4px 12px -4px var(--puff-orange-glow);
    flex-shrink: 0;
    text-decoration: none;
  }

  .site-avatar-only {
    margin: 0 auto;
    display: flex;
  }

  .site-details {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .site-name-label {
    font-size: 14px;
    font-weight: 600;
    color: var(--color-text-primary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .site-slug {
    font-size: 12px;
    color: var(--color-text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .sidebar-nav {
    flex: 1;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 8px 0 12px;
  }

  .nav-root {
    list-style: none;
    margin: 0;
    padding: 0 8px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .section-header {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 10px 12px;
    border: none;
    border-radius: var(--radius-md);
    background: transparent;
    font-size: 14px;
    font-weight: 600;
    color: var(--color-text-secondary);
    cursor: pointer;
    text-align: left;
    text-decoration: none;
    transition: all var(--transition-fast);
    position: relative;
  }

  .section-header:hover {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .section-header.active {
    color: var(--color-text-primary);
  }

  .section-header-left {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  .section-header-label {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .submenu-arrow {
    flex-shrink: 0;
    display: flex;
    color: var(--color-text-muted);
    transition: transform var(--transition-fast);
  }

  .submenu-arrow.submenu-arrow-open {
    transform: rotate(90deg);
  }

  .section-header:hover .submenu-arrow {
    color: var(--color-text-primary);
  }

  .chevron-wrap {
    flex-shrink: 0;
    display: flex;
    color: var(--color-text-muted);
    transition: transform 0.12s ease;
  }

  .chevron-wrap.chevron-open {
    transform: rotate(180deg);
  }

  /* Panneau des sous-pages d'une rubrique fermée, collé au bord droit de la colonne. */
  .flyout {
    position: fixed;
    z-index: var(--z-popover);
    min-width: 220px;
    max-width: 300px;
    max-height: calc(100vh - 16px);
    overflow-y: auto;
    padding: 8px;
    background: var(--color-bg-solid, #ffffff);
    border: 1px solid var(--color-border-hover);
    border-radius: var(--radius-xl);
    box-shadow: var(--shadow-lg);
    animation: fadeIn 100ms ease;
  }

  .flyout-title {
    margin: 0;
    padding: 6px 12px 8px;
    font-size: 13px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .flyout-list {
    display: flex;
    flex-direction: column;
    gap: 1px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .flyout-link {
    display: block;
    padding: 9px 12px;
    border-radius: var(--radius-md);
    font-size: 13.5px;
    font-weight: 500;
    color: var(--color-text-secondary);
    text-decoration: none;
    transition: background var(--transition-fast), color var(--transition-fast);
  }

  .flyout-link.nested {
    padding-left: 34px;
  }

  .flyout-link:hover,
  .flyout-link.active {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .flyout-link.active {
    font-weight: 600;
  }

  .flyout-group-label {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 12px 4px;
    font-size: 12px;
    font-weight: 600;
    color: var(--color-text-muted);
  }

  @media (prefers-reduced-motion: reduce) {
    .flyout {
      animation: none;
    }
  }

  .submenu-wrap {
    display: grid;
    grid-template-rows: 0fr;
    transition: grid-template-rows 0.12s ease;
  }

  .submenu-wrap.expanded {
    grid-template-rows: 1fr;
  }

  .submenu-inner {
    overflow: hidden;
    min-height: 0;
  }

  .submenu-list {
    list-style: none;
    margin: 0;
    padding: 4px 0 8px 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .submenu-link {
    display: block;
    padding: 8px 12px 8px 28px;
    margin-left: 8px;
    border-radius: var(--radius-md);
    font-size: 13px;
    font-weight: 500;
    color: var(--color-text-secondary);
    text-decoration: none;
    transition: all var(--transition-fast);
    position: relative;
  }

  .submenu-link:hover {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .submenu-link.active {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
    font-weight: 600;
  }

  .submenu-group {
    width: calc(100% - 8px);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    border: none;
    background: transparent;
    font-family: inherit;
    text-align: left;
    cursor: pointer;
  }

  .submenu-group.active {
    background: transparent;
  }

  .submenu-group-label {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .submenu-list.nested {
    padding: 2px 0 4px 16px;
  }

  .section-single {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    border-radius: var(--radius-md);
    color: var(--color-text-secondary);
    text-decoration: none;
    font-size: 14px;
    font-weight: 600;
    transition: all var(--transition-fast);
    position: relative;
  }

  .section-single:hover {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .section-single.active {
    background: var(--color-bg-elevated);
    color: var(--color-text-primary);
    box-shadow:
      var(--shadow-sm),
      inset 0 1px 0 var(--glass-highlight);
  }

  .section-single-label {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .nav-collapsed-icon {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    padding: 10px;
    border-radius: var(--radius-md);
    color: var(--color-text-secondary);
    text-decoration: none;
    transition: all var(--transition-fast);
  }

  .nav-update-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--color-primary);
    flex-shrink: 0;
  }

  .nav-update-dot.is-attention {
    background: var(--color-warning, #f59e0b);
  }

  .nav-update-dot-collapsed {
    position: absolute;
    top: 7px;
    right: 9px;
    box-shadow: 0 0 0 2px var(--color-bg-secondary);
  }

  .nav-collapsed-icon:hover {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .nav-collapsed-icon.active {
    background: var(--color-bg-elevated);
    color: var(--color-text-primary);
    box-shadow:
      var(--shadow-sm),
      inset 0 1px 0 var(--glass-highlight);
  }

  .builder-block {
    padding: 12px 12px 4px;
  }

  .builder-block.collapsed {
    display: flex;
    justify-content: center;
    padding-left: 8px;
    padding-right: 8px;
  }

  .builder-link {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    min-height: 44px;
    border-radius: var(--radius-full);
    font-size: 14px;
    font-weight: 600;
    color: var(--color-on-primary);
    text-decoration: none;
    transition:
      transform var(--transition-normal),
      box-shadow var(--transition-normal);
    background: var(--color-primary);
    box-shadow:
      0 1px 2px rgba(0, 0, 0, 0.16),
      0 6px 16px rgba(0, 0, 0, 0.12),
      inset 0 1px 0 rgba(255, 255, 255, 0.14);
  }

  .builder-link:hover {
    color: var(--color-on-primary);
    transform: translateY(-1px);
    box-shadow:
      0 2px 4px rgba(0, 0, 0, 0.16),
      0 10px 24px rgba(0, 0, 0, 0.16),
      inset 0 1px 0 rgba(255, 255, 255, 0.14);
  }

  .builder-link:active {
    transform: scale(0.97);
  }

  :global(.builder-external) {
    margin-left: auto;
    opacity: 0.7;
  }

  .builder-link-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    border-radius: var(--radius-md);
    border-radius: var(--radius-full);
    color: var(--color-on-primary);
    background: var(--color-primary);
    text-decoration: none;
    transition: transform var(--transition-normal);
  }

  .builder-link-icon:hover {
    color: var(--color-on-primary);
    transform: translateY(-1px);
  }

  .sidebar-footer {
    padding: 8px 12px 12px;
    margin-top: auto;
  }

  .menu-customize {
    display: block;
    margin: 6px 12px 4px;
    padding: 6px 8px;
    border: 0;
    background: none;
    color: var(--color-text-muted);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }

  .menu-customize:hover {
    color: var(--color-text-primary);
  }

  .menu-editor {
    flex: 1;
    overflow-y: auto;
    padding: 8px 12px;
  }

  .menu-editor-title {
    margin: 0 0 4px;
    font-size: 13px;
    font-weight: 700;
  }

  .menu-editor-help {
    margin: 0 0 10px;
    font-size: 12px;
    line-height: 1.5;
    color: var(--color-text-muted);
  }

  .menu-editor-list {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .menu-editor-row {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 4px;
    border-radius: var(--radius-md);
    font-size: 13px;
  }

  .menu-editor-row.hidden-row {
    opacity: 0.5;
  }

  .menu-editor-label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .menu-icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    border: 1px solid var(--color-border);
    border-radius: 8px;
    background: transparent;
    color: var(--color-text-secondary);
    cursor: pointer;
  }

  .menu-icon-btn:disabled {
    opacity: 0.35;
    cursor: default;
  }

  .menu-editor-error {
    margin: 8px 0 0;
    font-size: 12px;
    color: var(--color-error);
  }

  .menu-editor-actions {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    margin-top: 12px;
  }

  .menu-text-btn {
    padding: 8px 4px;
    border: 0;
    background: none;
    color: var(--color-text-muted);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }

  .menu-save-btn {
    padding: 8px 14px;
    border: 0;
    border-radius: var(--radius-md);
    background: var(--color-primary);
    color: var(--color-on-primary);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }

  .user-section {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px;
    border-radius: var(--radius-md);
  }

  .user-avatar {
    width: 32px;
    height: 32px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--puff-green);
    color: var(--puff-green-ink);
    font-weight: 700;
    font-size: 13px;
    border-radius: var(--radius-full);
    flex-shrink: 0;
  }

  .user-info {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .user-name {
    font-size: 13px;
    font-weight: 500;
    color: var(--color-text-primary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .user-email {
    font-size: 11px;
    color: var(--color-text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .user-menu-btn {
    width: 28px;
    height: 28px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: transparent;
    border: none;
    border-radius: var(--radius-md);
    color: var(--color-text-muted);
    cursor: pointer;
    transition: all var(--transition-fast);
    flex-shrink: 0;
  }

  .user-menu-btn:hover {
    background: var(--color-bg-tertiary);
    color: var(--color-error);
  }

  .collapsed .user-section {
    flex-direction: column;
    gap: 8px;
    padding: 8px 4px;
  }

  .collapsed .user-avatar {
    margin: 0 auto;
  }

  .user-menu-btn-solo {
    margin: 0 auto;
  }

  @media (max-width: 768px) {
    .sidebar,
    .sidebar.collapsed {
      position: fixed;
      inset: 8px auto 8px 8px;
      z-index: var(--z-modal);
      width: min(280px, 85vw);
      height: auto;
      margin: 0;
      background: var(--color-bg-solid, #ffffff);
      transform: translateX(-100%);
      visibility: hidden;
      transition:
        transform var(--transition-smooth),
        visibility 0s linear 0.3s;
    }

    .sidebar.mobile-open {
      transform: none;
      visibility: visible;
      box-shadow: var(--shadow-xl);
      transition: transform var(--transition-smooth);
    }

    .sidebar-top {
      display: none;
    }
  }

  @media (max-width: 768px) and (prefers-reduced-motion: reduce) {
    .sidebar,
    .sidebar.mobile-open {
      transition: none;
    }
  }
</style>
