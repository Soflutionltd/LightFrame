<!--
  LIGHTFRAME - Pages Manager (DataTable-powered)
-->
<script lang="ts">
  import { goto } from '$app/navigation';
  import { AppTopbar, DataTable } from '#lib/components/app/index.js';
  import { ui } from '#lib/stores/ui.svelte.js';
  import { Plus, FileText, Edit, Copy, Trash2, Clock, Home, Check, PenSquare, X } from '#lib/components/icons.js';
  import type { Page } from '#lib/types/index.js';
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
    updatedAt: string;
    /** Date de mise en ligne programmée, mise en forme ; vide sans programmation. */
    scheduledFor: string;
  }

  function toRow(p: Page): PageRow {
    return {
      id: p.id,
      title: p.title,
      slug: p.slug || '/',
      status: p.status,
      isHomepage: p.is_homepage,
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

  let visible = $derived.by(() => {
    if (activeTab === 'published') return pages.filter((p) => p.status === 'published');
    if (activeTab === 'draft') return pages.filter((p) => p.status === 'draft');
    return pages;
  });

  const columns = [
    { key: 'title', label: m.common_title(), sortable: true, accessor: (p: PageRow) => p.title },
    { key: 'status', label: m.common_status(), width: '130px' },
    { key: 'slug', label: m.common_slug(), width: '180px', accessor: (p: PageRow) => p.slug },
    { key: 'updatedAt', label: m.common_modified(), width: '140px' },
    { key: 'actions', label: '', width: '160px', align: 'right' as const }
  ];

  function requireWritable(): boolean {
    if (!writable) {
      ui.error(m.common_no_db());
      return false;
    }
    return true;
  }

  async function createPage() {
    if (!requireWritable()) return;
    const slug = `/page-${Math.random().toString(36).slice(2, 6)}`;
    try {
      const res = await fetch(`/api/sites/${siteId}/pages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug })
      });
      if (!res.ok) throw new Error();
      const created = (await res.json()) as Page;
      await goto(`/app/sites/${siteId}/editor?page=${created.id}`);
    } catch {
      ui.error(m.pages_create_failed());
    }
  }

  let quickEditId = $state<string | null>(null);
  let qe = $state<{ title: string; slug: string; status: 'published' | 'draft' }>({
    title: '',
    slug: '',
    status: 'draft'
  });

  function startQuickEdit(p: PageRow) {
    quickEditId = p.id;
    qe = { title: p.title, slug: p.slug, status: p.status };
  }
  function cancelQuickEdit() {
    quickEditId = null;
  }
  async function saveQuickEdit(p: PageRow) {
    if (!requireWritable()) return;
    const payload = { title: qe.title.trim() || p.title, slug: qe.slug.trim() || p.slug, status: qe.status };
    try {
      const res = await fetch(`/api/pages/${p.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) throw new Error();
      pages = pages.map((x) =>
        x.id === p.id ? { ...x, ...payload, updatedAt: relativeTime(new Date().toISOString()) } : x
      );
      quickEditId = null;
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
    pages = pages.filter((p) => !ok.includes(p.id));
    return ok.length;
  }

  async function deleteOne(p: PageRow) {
    if (!requireWritable()) return;
    if (!confirm(m.common_delete_confirm({ title: p.title }))) return;
    const n = await deletePages([p.id]);
    if (n) ui.success(m.pages_deleted());
    else ui.error(m.common_delete_failed());
  }

  async function bulkDelete(ids: string[], clear: () => void) {
    if (!requireWritable()) return;
    if (!confirm(m.pages_bulk_delete_confirm({ count: ids.length }))) return;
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
    emptyTitle={m.pages_empty_title()}
    emptyHint={m.pages_empty_hint()}
  >
    {#snippet toolbarEnd()}
      <button type="button" class="btn btn-primary" onclick={createPage}>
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
          <input class="qe-input" bind:value={qe.title} placeholder={m.common_title()} aria-label={m.common_title()} />
        {:else}
          <a href="/app/sites/{siteId}/editor?page={pg.id}" class="page-link">
            <FileText size={18} />
            <span class="page-title">{pg.title}</span>
            {#if pg.isHomepage}
              <span class="homepage-badge"><Home size={12} /> {m.pages_homepage()}</span>
            {/if}
          </a>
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
          <input class="qe-input" bind:value={qe.slug} placeholder="/slug" aria-label={m.common_slug()} />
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
</style>
