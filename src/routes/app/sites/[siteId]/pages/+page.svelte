<!--
  LIGHTFRAME - Pages Manager (DataTable-powered)
-->
<script lang="ts">
  import { goto, invalidateAll } from '$app/navigation';
  import { AppTopbar, DataTable } from '#lib/components/app/index.js';
  import { ui } from '#lib/stores/ui.svelte.js';
  import { Plus, FileText, Edit, Copy, Trash2, Clock, Home, Check, PenSquare, X, ChevronRight, CornerDownRight, Globe } from '#lib/components/icons.js';
  import type { Page, PageSummary } from '#lib/types/index.js';
  import { descendantsOf, leafSlug, treeRows } from '#lib/utils/page-tree.js';
  import { getLocale, relativeTime } from '#lib/i18n.js';
  import { m } from '#lib/paraglide/messages.js';

  let { data } = $props();

  let siteId = $derived(data.siteId);
  let siteSlug = $derived(data.site?.slug ?? '');
  let writable = $derived(data.writable);

  interface PageRow {
    id: string;
    title: string;
    slug: string;
    status: 'published' | 'draft';
    isHomepage: boolean;
    parent_id: string | null;
    updatedAt: string;
    /** Date de mise en ligne programmée, mise en forme ; vide sans programmation. */
    scheduledFor: string;
  }

  function toRow(p: PageSummary): PageRow {
    return {
      id: p.id,
      title: p.title,
      slug: p.slug || '/',
      status: p.status,
      isHomepage: p.is_homepage,
      parent_id: p.parent_id ?? null,
      updatedAt: relativeTime(p.updated_at),
      scheduledFor: p.publish_at
        ? new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(p.publish_at))
        : ''
    };
  }

  let pages = $state<PageRow[]>([]);
  $effect(() => {
    pages = (data.pages ?? []).map(toRow);
  });

  let activeTab = $state('all');

  let publishedCount = $derived(pages.filter((p) => p.status === 'published').length);
  let draftCount = $derived(pages.filter((p) => p.status === 'draft').length);

  let filtered = $derived.by(() => {
    if (activeTab === 'published') return pages.filter((p) => p.status === 'published');
    if (activeTab === 'draft') return pages.filter((p) => p.status === 'draft');
    return pages;
  });

  /** Pages dépliées : leurs sous-pages sont affichées. */
  let expanded = $state<Set<string>>(new Set());
  let query = $state('');

  /** Ordre de l'arborescence : accueil d'abord, puis chaque page suivie de ses sous-pages, par titre. */
  let tree = $derived(
    treeRows(filtered, (a, b) => Number(b.isHomepage) - Number(a.isHomepage) || a.title.localeCompare(b.title, getLocale(), { numeric: true }))
  );
  let depthOf = $derived(new Map(tree.map((row) => [row.page.id, row.depth])));
  let childCountOf = $derived(new Map(tree.map((row) => [row.page.id, row.childCount])));

  /**
   * Traits de l'arborescence de chaque ligne : `rails[k]` dit si un trait vertical traverse la ligne
   * au niveau k (un frère suit plus bas), `last` si la page est la dernière sous-page de son parent.
   */
  let branchOf = $derived.by(() => {
    const lastOf = new Map<string, boolean>();
    // Parcours à rebours : une page est la dernière de ses frères si aucun frère n'a été vu après elle.
    const seen: boolean[] = [];
    for (let i = tree.length - 1; i >= 0; i--) {
      const { page, depth } = tree[i];
      lastOf.set(page.id, !seen[depth]);
      seen.length = depth;
      seen[depth] = true;
    }
    const out = new Map<string, { rails: boolean[]; last: boolean }>();
    const path: string[] = [];
    for (const { page, depth } of tree) {
      path.length = depth;
      out.set(page.id, { rails: path.slice(1).map((id) => !lastOf.get(id)), last: lastOf.get(page.id) ?? true });
      path.push(page.id);
    }
    return out;
  });

  /** Lignes montrées : une sous-page n'apparaît que si tous ses parents sont dépliés ; une recherche montre tout. */
  let visible = $derived.by(() => {
    if (query.trim()) return tree.map((row) => row.page);
    const byId = new Map(filtered.map((p) => [p.id, p]));
    const shown = (p: PageRow): boolean => {
      const parent = p.parent_id ? byId.get(p.parent_id) : undefined;
      return !parent || (expanded.has(parent.id) && shown(parent));
    };
    return tree.map((row) => row.page).filter(shown);
  });

  function toggleExpanded(id: string) {
    const next = new Set(expanded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    expanded = next;
  }

  const columns = [
    { key: 'title', label: m.common_title(), accessor: (p: PageRow) => p.title },
    { key: 'status', label: m.common_status(), width: '130px' },
    { key: 'slug', label: m.common_slug(), width: '180px', accessor: (p: PageRow) => p.slug },
    { key: 'updatedAt', label: m.common_modified(), width: '140px' },
    { key: 'actions', label: '', width: '200px', align: 'right' as const }
  ];

  function requireWritable(): boolean {
    if (!writable) {
      ui.error(m.common_no_db());
      return false;
    }
    return true;
  }

  /** Message d'erreur renvoyé par l'API, sinon `fallback`. */
  async function failureMessage(res: Response, fallback: string): Promise<string> {
    const body = (await res.json().catch(() => null)) as { message?: string } | null;
    return body?.message || fallback;
  }

  async function createPage(parentId: string | null = null) {
    if (!requireWritable()) return;
    const slug = `page-${Math.random().toString(36).slice(2, 6)}`;
    try {
      const res = await fetch(`/api/sites/${siteId}/pages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, parent_id: parentId })
      });
      if (!res.ok) {
        ui.error(await failureMessage(res, m.pages_create_failed()));
        return;
      }
      const created = (await res.json()) as Page;
      await goto(`/app/sites/${siteId}/editor?page=${created.id}`);
    } catch {
      ui.error(m.pages_create_failed());
    }
  }

  let quickEditId = $state<string | null>(null);
  let qe = $state<{ title: string; slug: string; status: 'published' | 'draft'; parentId: string | null }>({
    title: '',
    slug: '',
    status: 'draft',
    parentId: null
  });

  /** Début d'adresse imposé par la page parente choisie dans l'édition rapide. */
  let qePrefix = $derived.by(() => {
    const parent = qe.parentId ? pages.find((p) => p.id === qe.parentId) : undefined;
    return parent ? `${parent.slug}/` : '';
  });

  /** Pages sous lesquelles `p` peut être rangée : ni elle-même, ni ses sous-pages, ni l'accueil. */
  function parentChoices(p: PageRow): PageRow[] {
    const excluded = new Set([p.id, ...descendantsOf(pages, p.id).map((d) => d.id)]);
    return tree.map((row) => row.page).filter((other) => !other.isHomepage && !excluded.has(other.id));
  }

  function startQuickEdit(p: PageRow) {
    quickEditId = p.id;
    qe = { title: p.title, slug: p.parent_id ? leafSlug(p.slug) : p.slug, status: p.status, parentId: p.parent_id };
  }
  function cancelQuickEdit() {
    quickEditId = null;
  }
  async function saveQuickEdit(p: PageRow) {
    if (!requireWritable()) return;
    const payload = { title: qe.title.trim() || p.title, slug: qe.slug.trim() || p.slug, status: qe.status, parent_id: qe.parentId };
    try {
      const res = await fetch(`/api/pages/${p.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        ui.error(await failureMessage(res, m.common_update_failed()));
        return;
      }
      quickEditId = null;
      // Le parent ou l'adresse a pu changer : les sous-pages ont suivi, la liste est relue en entier.
      if (qe.parentId) expanded = new Set([...expanded, qe.parentId]);
      await invalidateAll();
      ui.success(m.pages_updated());
    } catch {
      ui.error(m.common_update_failed());
    }
  }

  async function duplicatePage(id: string) {
    if (!requireWritable()) return;
    try {
      const res = await fetch(`/api/pages/${id}`, { method: 'POST' });
      if (!res.ok) throw new Error();
      const copy = (await res.json()) as Page;
      pages = [...pages, toRow(copy)];
      if (copy.parent_id) expanded = new Set([...expanded, copy.parent_id]);
      ui.success(m.pages_duplicated());
    } catch {
      ui.error(m.common_duplicate_failed());
    }
  }

  async function deletePages(ids: string[]) {
    const results = await Promise.all(
      ids.map((id) => fetch(`/api/pages/${id}`, { method: 'DELETE' }).then((r) => r.ok).catch(() => false))
    );
    const ok = ids.filter((_, i) => results[i]);
    // Les sous-pages d'une page supprimée remontent d'un niveau, avec une nouvelle adresse : liste relue.
    if (ok.some((id) => pages.some((p) => p.parent_id === id))) await invalidateAll();
    else pages = pages.filter((p) => !ok.includes(p.id));
    return ok.length;
  }

  async function deleteOne(p: PageRow) {
    if (!requireWritable()) return;
    if (!(await ui.confirm({ message: m.common_delete_confirm({ title: p.title }), tone: 'danger' }))) return;
    const n = await deletePages([p.id]);
    if (n) ui.success(m.pages_deleted());
    else ui.error(m.common_delete_failed());
  }

  async function bulkDelete(ids: string[], clear: () => void) {
    if (!requireWritable()) return;
    if (!(await ui.confirm({ message: m.pages_bulk_delete_confirm({ count: ids.length }), tone: 'danger' }))) return;
    const n = await deletePages(ids);
    clear();
    if (n) ui.success(m.pages_bulk_deleted({ count: n }));
    else ui.error(m.common_delete_failed());
  }
</script>

<svelte:head>
  <title>{m.nav_pages()} | Lightframe</title>
</svelte:head>

<AppTopbar title={m.nav_pages()} description={m.pages_description()} siteId={siteId} siteSlug={siteSlug} monoSite={data.monoSite} />

<div class="pages-manager">
  <DataTable
    rows={visible}
    {columns}
    getId={(p) => p.id}
    searchValue={(p) => `${p.title} ${p.slug}`}
    searchPlaceholder={m.pages_search()}
    selectable
    tabs={[
      { id: 'all', label: m.pages_tab_all(), count: pages.length },
      { id: 'published', label: m.pages_tab_published(), count: publishedCount },
      { id: 'draft', label: m.common_drafts(), count: draftCount }
    ]}
    bind:activeTab
    bind:query
    emptyTitle={m.pages_empty_title()}
    emptyHint={m.pages_empty_hint()}
  >
    {#snippet toolbarEnd()}
      <a class="btn btn-secondary" href="/app/sites/{siteId}/tools/import">
        <Globe size={16} />
        {m.clone_btn()}
      </a>
      <button type="button" class="btn btn-primary" onclick={() => createPage()}>
        <Plus size={18} />
        {m.pages_new()}
      </button>
    {/snippet}

    {#snippet bulkActions(ids, clear)}
      <button type="button" class="bulk-btn danger" onclick={() => bulkDelete(ids, clear)}>
        <Trash2 size={14} />
        {m.common_delete()}
      </button>
    {/snippet}

    {#snippet cell(pg, col)}
      {#if col.key === 'title'}
        {#if quickEditId === pg.id}
          <div class="qe-stack">
            <input class="qe-input" bind:value={qe.title} placeholder={m.common_title()} aria-label={m.common_title()} />
            {#if !pg.isHomepage}
              <select class="qe-input" bind:value={qe.parentId} aria-label={m.pages_parent()}>
                <option value={null}>{m.pages_parent()} : {m.pages_parent_none()}</option>
                {#each parentChoices(pg) as choice (choice.id)}
                  <option value={choice.id}>{'— '.repeat(depthOf.get(choice.id) ?? 0)}{choice.title}</option>
                {/each}
              </select>
            {/if}
          </div>
        {:else}
          {@const depth = query.trim() ? 0 : (depthOf.get(pg.id) ?? 0)}
          {@const children = childCountOf.get(pg.id) ?? 0}
          {@const branch = depth > 0 ? branchOf.get(pg.id) : undefined}
          <div class="tree-cell" class:nested={depth > 0} style:padding-left="calc({depth} * var(--tree-indent))">
            {#if branch}
              {#each branch.rails as rail, level (level)}
                {#if rail}<span class="tree-rail" style:--tree-level={level} aria-hidden="true"></span>{/if}
              {/each}
              {#if !branch.last}<span class="tree-rail" style:--tree-level={depth - 1} aria-hidden="true"></span>{/if}
              <span class="tree-elbow" class:leaf={children === 0} style:--tree-level={depth - 1} aria-hidden="true"></span>
            {/if}
            {#if children > 0 && !query.trim() && expanded.has(pg.id)}
              <span class="tree-stem" style:--tree-level={depth} aria-hidden="true"></span>
            {/if}
            {#if children > 0 && !query.trim()}
              <button
                type="button"
                class="tree-toggle"
                class:open={expanded.has(pg.id)}
                aria-expanded={expanded.has(pg.id)}
                aria-label={expanded.has(pg.id) ? m.pages_collapse() : m.pages_expand()}
                title={expanded.has(pg.id) ? m.pages_collapse() : m.pages_expand()}
                onclick={() => toggleExpanded(pg.id)}
              >
                <ChevronRight size={14} />
                <span class="tree-count">{children}</span>
              </button>
            {:else}
              <span class="tree-spacer" aria-hidden="true"></span>
            {/if}
            <a href="/app/sites/{siteId}/editor?page={pg.id}" class="page-link">
              <FileText size={18} />
              <span class="page-title">{pg.title}</span>
              {#if pg.isHomepage}
                <span class="homepage-badge"><Home size={12} /> {m.pages_homepage()}</span>
              {/if}
            </a>
          </div>
        {/if}
      {:else if col.key === 'status'}
        {#if quickEditId === pg.id}
          <select class="qe-input" bind:value={qe.status} aria-label={m.common_status()}>
            <option value="draft">{m.common_draft()}</option>
            <option value="published">{m.pages_status_published()}</option>
          </select>
        {:else}
          <span class="status-badge" class:published={pg.status === 'published'} class:draft={pg.status === 'draft'}>
            {#if pg.status === 'published'}<Check size={12} />{/if}
            {pg.status === 'published' ? m.pages_status_published() : m.common_draft()}
          </span>
          {#if pg.scheduledFor}
            <span class="status-badge scheduled" title={m.pub_scheduled_for({ date: pg.scheduledFor })}>
              <Clock size={12} />
              {m.pages_status_scheduled()}
            </span>
          {/if}
        {/if}
      {:else if col.key === 'slug'}
        {#if quickEditId === pg.id}
          <div class="qe-slug">
            {#if qePrefix}<code class="qe-prefix">{qePrefix}</code>{/if}
            <input class="qe-input" bind:value={qe.slug} placeholder="slug" aria-label={m.common_slug()} />
          </div>
        {:else}
          <code class="slug">{pg.slug}</code>
        {/if}
      {:else if col.key === 'updatedAt'}
        <span class="date"><Clock size={14} /> {pg.updatedAt}</span>
      {:else if col.key === 'actions'}
        {#if quickEditId === pg.id}
          <div class="actions-cell">
            <button type="button" class="action-btn-sm save" title={m.common_save()} onclick={() => saveQuickEdit(pg)}>
              <Check size={16} />
            </button>
            <button type="button" class="action-btn-sm" title={m.common_cancel()} onclick={cancelQuickEdit}>
              <X size={16} />
            </button>
          </div>
        {:else}
          <div class="actions-cell">
            <button type="button" class="action-btn-sm" title={m.common_quick_edit()} onclick={() => startQuickEdit(pg)}>
              <PenSquare size={16} />
            </button>
            <a href="/app/sites/{siteId}/editor?page={pg.id}" class="action-btn-sm" title={m.common_edit()}>
              <Edit size={16} />
            </a>
            {#if !pg.isHomepage}
              <button type="button" class="action-btn-sm" title={m.pages_add_child()} aria-label={m.pages_add_child()} onclick={() => createPage(pg.id)}>
                <CornerDownRight size={16} />
              </button>
            {/if}
            <button type="button" class="action-btn-sm" title={m.common_duplicate()} onclick={() => duplicatePage(pg.id)}>
              <Copy size={16} />
            </button>
            <button type="button" class="action-btn-sm danger-hover" title={m.common_delete()} onclick={() => deleteOne(pg)}>
              <Trash2 size={16} />
            </button>
          </div>
        {/if}
      {/if}
    {/snippet}
  </DataTable>
</div>

<style>
  .pages-manager {
    padding: 32px 24px;
    /* Pleine largeur, alignée sur la barre du haut ; plafonnée et centrée sur les très grands écrans. */
    width: 100%;
    max-width: 1680px;
    margin: 0 auto;
  }

  .btn {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 10px 18px;
    border-radius: var(--radius-md);
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    border: none;
    text-decoration: none;
    transition: all var(--transition-fast);
  }

  .btn-primary {
    background: var(--color-primary);
    color: var(--color-on-primary);
    box-shadow: 0 1px 3px color-mix(in srgb, var(--color-primary) 35%, transparent);
  }

  .btn-primary:hover {
    filter: brightness(1.05);
    transform: translateY(-1px);
  }

  .btn-secondary {
    background: var(--color-bg-primary);
    color: var(--color-text-primary);
    border: 1px solid var(--color-border);
  }

  .btn-secondary:hover {
    background: var(--color-bg-secondary);
    border-color: var(--color-border-hover);
  }

  .bulk-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 6px 12px;
    font-size: 13px;
    font-weight: 500;
    border: 1px solid var(--color-border);
    background: var(--color-bg-primary);
    border-radius: var(--radius-md);
    color: var(--color-text-secondary);
    cursor: pointer;
    transition: all var(--transition-fast);
  }

  .bulk-btn.danger:hover {
    background: var(--color-error-bg);
    color: var(--color-error);
    border-color: color-mix(in srgb, var(--color-error) 30%, transparent);
  }

  .page-link {
    display: flex;
    align-items: center;
    gap: 10px;
    text-decoration: none;
    color: var(--color-text-muted);
  }

  .page-title {
    font-weight: 500;
    color: var(--color-text-primary);
  }

  /* L'icône garde sa taille quand un titre décalé passe sur deux lignes. */
  .page-link :global(svg) {
    flex-shrink: 0;
  }

  .page-link:hover .page-title {
    color: var(--color-primary);
  }

  .homepage-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 8px;
    background: var(--color-primary-50);
    color: var(--color-primary);
    font-size: 11px;
    font-weight: 500;
    border-radius: var(--radius-full);
  }

  .status-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px 10px;
    font-size: 12px;
    font-weight: 500;
    border-radius: var(--radius-full);
  }

  .status-badge.published {
    background: var(--color-success-bg);
    color: var(--color-success);
  }

  .status-badge.draft {
    background: var(--color-bg-tertiary);
    color: var(--color-text-muted);
  }

  .status-badge.scheduled {
    margin-left: 6px;
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .slug {
    font-size: 13px;
    color: var(--color-text-muted);
    background: var(--color-bg-tertiary);
    padding: 3px 8px;
    border-radius: var(--radius-sm);
    font-family: var(--font-mono);
  }

  .date {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    color: var(--color-text-muted);
  }

  .actions-cell {
    display: flex;
    align-items: center;
    gap: 4px;
    justify-content: flex-end;
  }

  .action-btn-sm {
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
    text-decoration: none;
    transition: all var(--transition-fast);
  }

  .action-btn-sm:hover {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .action-btn-sm.danger-hover:hover {
    background: var(--color-error-bg);
    color: var(--color-error);
  }

  .action-btn-sm.save {
    color: var(--color-success);
  }

  .action-btn-sm.save:hover {
    background: var(--color-success-bg);
  }

  .qe-input {
    width: 100%;
    padding: 7px 10px;
    border: 1px solid var(--color-primary);
    border-radius: var(--radius-sm);
    background: var(--color-bg-primary);
    color: var(--color-text-primary);
    font-size: 13px;
    font-family: var(--font-sans);
    outline: none;
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary) 10%, transparent);
  }

  /* Les traits de l'arborescence se placent sur toute la hauteur de la cellule du titre. */
  .pages-manager :global(td:has(> .tree-cell)) {
    position: relative;
  }

  .tree-cell {
    /* Décalage par niveau ; origine = marge de la cellule (16px) + centre du chevron (14px). */
    --tree-indent: 32px;
    --tree-origin: 30px;
    --tree-line: var(--color-border-hover);
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .tree-rail,
  .tree-elbow,
  .tree-stem {
    position: absolute;
    left: calc(var(--tree-origin) + var(--tree-level) * var(--tree-indent));
    border-left: 1.5px solid var(--tree-line);
    pointer-events: none;
  }

  /* Trait vertical qui traverse toute la ligne : un frère suit plus bas. */
  .tree-rail {
    top: 0;
    bottom: 0;
  }

  /* Coude └ : descend jusqu'au milieu de la ligne puis rejoint le chevron (ou l'icône d'une page sans enfant). */
  .tree-elbow {
    top: 0;
    height: 50%;
    width: calc(var(--tree-indent) - 14px);
    border-bottom: 1.5px solid var(--tree-line);
    border-bottom-left-radius: 8px;
  }

  .tree-elbow.leaf {
    width: calc(var(--tree-indent) + 26px);
  }

  /* Départ du trait sous le chevron d'une page dépliée. */
  .tree-stem {
    top: calc(50% + 13px);
    bottom: 0;
  }

  .tree-cell.nested .page-title {
    font-size: 13px;
    color: var(--color-text-secondary);
  }

  .tree-cell.nested .page-link:hover .page-title {
    color: var(--color-primary);
  }

  /* Même largeur que le bouton : les titres d'un même niveau restent alignés. */
  .tree-toggle,
  .tree-spacer {
    flex: 0 0 auto;
    min-width: 40px;
  }

  .tree-toggle {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    height: 26px;
    padding: 0 6px;
    background: transparent;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-full);
    color: var(--color-text-muted);
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    transition: all var(--transition-fast);
  }

  .tree-toggle :global(svg) {
    transition: transform var(--transition-fast);
  }

  .tree-toggle.open :global(svg) {
    transform: rotate(90deg);
  }

  .tree-toggle:hover {
    color: var(--color-primary);
    border-color: var(--color-primary);
  }

  .tree-toggle:focus-visible {
    outline: 2px solid var(--color-primary);
    outline-offset: 2px;
  }

  .qe-stack {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .qe-slug {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .qe-prefix {
    flex: 0 1 auto;
    max-width: 50%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    color: var(--color-text-muted);
  }
</style>
