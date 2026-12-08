<!--
  LIGHTFRAME - DataTable
  Reusable, headless-ish data table: status tabs, search, sortable columns,
  row selection + bulk actions, sticky header, pagination, loading/empty states.

  The parent supplies:
    - rows (already filtered by the active tab, if tabs are used)
    - columns (describe headers, sort accessors, alignment)
    - a `cell` snippet to render each cell
  DataTable owns search, sort, selection and pagination over the given rows.
-->
<script lang="ts" generics="T">
  import type { Snippet } from 'svelte';
  import {
    Search,
    ArrowUp,
    ArrowDown,
    ArrowUpDown,
    ChevronLeft,
    ChevronRight,
    ChevronsLeft,
    ChevronsRight,
    Inbox,
    X,
    List,
    LayoutGrid
  } from '#lib/components/icons.js';
  import { m } from '#lib/paraglide/messages.js';

  type Align = 'left' | 'center' | 'right';

  interface Column {
    key: string;
    label: string;
    sortable?: boolean;
    width?: string;
    align?: Align;
    /** Value used for sorting & search. Defaults to (row as any)[key]. */
    accessor?: (row: T) => string | number | null | undefined;
  }

  interface Tab {
    id: string;
    label: string;
    count?: number;
  }

  let {
    rows,
    columns,
    getId,
    cell,
    searchValue,
    searchPlaceholder = m.table_search(),
    tabs = [],
    activeTab = $bindable('all'),
    query = $bindable(''),
    selectable = false,
    bulkActions,
    toolbarEnd,
    empty,
    card,
    view = $bindable('table'),
    emptyTitle = m.table_empty(),
    emptyHint = '',
    loading = false,
    pageSize = 10
  }: {
    rows: T[];
    columns: Column[];
    getId: (row: T) => string;
    cell: Snippet<[T, Column]>;
    searchValue?: (row: T) => string;
    searchPlaceholder?: string;
    tabs?: Tab[];
    activeTab?: string;
    /** Texte de la recherche, lisible par le parent (ex. tout déplier pendant une recherche). */
    query?: string;
    selectable?: boolean;
    bulkActions?: Snippet<[string[], () => void]>;
    toolbarEnd?: Snippet;
    empty?: Snippet;
    card?: Snippet<[T]>;
    view?: 'table' | 'grid';
    emptyTitle?: string;
    emptyHint?: string;
    loading?: boolean;
    pageSize?: number;
  } = $props();

  let sortKey = $state<string | null>(null);
  let sortDir = $state<'asc' | 'desc'>('asc');
  let pageIndex = $state(0);
  let selectedIds = $state<Set<string>>(new Set());

  function colValue(row: T, col: Column): string | number {
    const v = col.accessor ? col.accessor(row) : (row as Record<string, unknown>)[col.key];
    if (v == null) return '';
    return typeof v === 'number' ? v : String(v);
  }

  function rowSearchText(row: T): string {
    if (searchValue) return searchValue(row).toLowerCase();
    return columns
      .map((c) => colValue(row, c))
      .join(' ')
      .toLowerCase();
  }

  let searched = $derived.by(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => rowSearchText(r).includes(q));
  });

  let sorted = $derived.by(() => {
    if (!sortKey) return searched;
    const col = columns.find((c) => c.key === sortKey);
    if (!col) return searched;
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...searched].sort((a, b) => {
      const av = colValue(a, col);
      const bv = colValue(b, col);
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
      return String(av).localeCompare(String(bv), undefined, { numeric: true }) * dir;
    });
  });

  let totalPages = $derived(Math.max(1, Math.ceil(sorted.length / pageSize)));

  // Keep pageIndex valid as data changes.
  $effect(() => {
    void sorted.length;
    void activeTab;
    if (pageIndex > totalPages - 1) pageIndex = totalPages - 1;
    if (pageIndex < 0) pageIndex = 0;
  });

  // Reset to first page when search or tab changes.
  $effect(() => {
    void query;
    void activeTab;
    pageIndex = 0;
  });

  let pageRows = $derived(sorted.slice(pageIndex * pageSize, pageIndex * pageSize + pageSize));

  let rangeStart = $derived(sorted.length === 0 ? 0 : pageIndex * pageSize + 1);
  let rangeEnd = $derived(Math.min(sorted.length, (pageIndex + 1) * pageSize));

  function toggleSort(col: Column) {
    if (!col.sortable) return;
    if (sortKey === col.key) {
      sortDir = sortDir === 'asc' ? 'desc' : 'asc';
    } else {
      sortKey = col.key;
      sortDir = 'asc';
    }
  }

  function clearSelection() {
    selectedIds = new Set();
  }

  function toggleRow(id: string) {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    selectedIds = next;
  }

  let allOnPageSelected = $derived(pageRows.length > 0 && pageRows.every((r) => selectedIds.has(getId(r))));

  function toggleAllOnPage() {
    const next = new Set(selectedIds);
    if (allOnPageSelected) {
      pageRows.forEach((r) => next.delete(getId(r)));
    } else {
      pageRows.forEach((r) => next.add(getId(r)));
    }
    selectedIds = next;
  }

  let selectedArray = $derived([...selectedIds]);
</script>

<div class="dt">
  <div class="dt-toolbar">
    <div class="dt-toolbar-left">
      {#if tabs.length}
        <div class="dt-tabs" role="tablist">
          {#each tabs as tab (tab.id)}
            <button
              type="button"
              role="tab"
              class="dt-tab"
              class:active={activeTab === tab.id}
              aria-selected={activeTab === tab.id}
              onclick={() => (activeTab = tab.id)}
            >
              {tab.label}
              {#if tab.count !== undefined}
                <span class="dt-tab-count">{tab.count}</span>
              {/if}
            </button>
          {/each}
        </div>
      {/if}
    </div>

    <div class="dt-toolbar-right">
      <div class="dt-search">
        <Search size={16} />
        <input
          type="search"
          class="dt-search-input"
          placeholder={searchPlaceholder}
          bind:value={query}
        />
      </div>
      {#if card}
        <div class="dt-view-toggle" role="group" aria-label={m.table_view_mode()}>
          <button
            type="button"
            class="dt-view-btn"
            class:active={view === 'table'}
            onclick={() => (view = 'table')}
            aria-label={m.table_view_list()}
            title={m.table_view_list()}
          >
            <List size={16} />
          </button>
          <button
            type="button"
            class="dt-view-btn"
            class:active={view === 'grid'}
            onclick={() => (view = 'grid')}
            aria-label={m.table_view_grid()}
            title={m.table_view_grid()}
          >
            <LayoutGrid size={16} />
          </button>
        </div>
      {/if}
      {#if toolbarEnd}
        {@render toolbarEnd()}
      {/if}
    </div>
  </div>

  {#if selectable && selectedArray.length > 0}
    <div class="dt-bulkbar">
      <span class="dt-bulk-count">
        {m.table_n_selected({ count: selectedArray.length })}
      </span>
      <div class="dt-bulk-actions">
        {#if bulkActions}
          {@render bulkActions(selectedArray, clearSelection)}
        {/if}
        <button type="button" class="dt-bulk-clear" onclick={clearSelection}>
          <X size={14} />
          {m.table_clear()}
        </button>
      </div>
    </div>
  {/if}

  {#if view === 'grid' && card}
    <div class="dt-grid-wrap">
      {#if loading}
        <div class="dt-state">{m.common_loading()}</div>
      {:else if sorted.length === 0}
        {#if empty}
          {@render empty()}
        {:else}
          <div class="dt-empty">
            <Inbox size={38} />
            <h3>{query ? m.table_no_results() : emptyTitle}</h3>
            <p>{query ? m.table_no_match({ query }) : emptyHint}</p>
          </div>
        {/if}
      {:else}
        <div class="dt-grid">
          {#each pageRows as row (getId(row))}
            {@render card(row)}
          {/each}
        </div>
      {/if}
    </div>
  {:else}
  <div class="dt-table-wrap">
    {#if loading}
      <div class="dt-state">{m.common_loading()}</div>
    {:else}
      <table class="dt-table">
        <thead>
          <tr>
            {#if selectable}
              <th class="dt-checkbox-col">
                <input
                  type="checkbox"
                  class="dt-checkbox"
                  checked={allOnPageSelected}
                  onchange={toggleAllOnPage}
                  aria-label={m.table_select_all()}
                />
              </th>
            {/if}
            {#each columns as col (col.key)}
              <th
                style:width={col.width}
                style:text-align={col.align ?? 'left'}
                class:sortable={col.sortable}
              >
                {#if col.sortable}
                  <button type="button" class="dt-sort" onclick={() => toggleSort(col)}>
                    {col.label}
                    {#if sortKey === col.key}
                      {#if sortDir === 'asc'}<ArrowUp size={13} />{:else}<ArrowDown size={13} />{/if}
                    {:else}
                      <ArrowUpDown size={13} class="dt-sort-idle" />
                    {/if}
                  </button>
                {:else}
                  <span>{col.label}</span>
                {/if}
              </th>
            {/each}
          </tr>
        </thead>
        <tbody>
          {#each pageRows as row (getId(row))}
            <tr class="dt-row" class:selected={selectedIds.has(getId(row))}>
              {#if selectable}
                <td class="dt-checkbox-col">
                  <input
                    type="checkbox"
                    class="dt-checkbox"
                    checked={selectedIds.has(getId(row))}
                    onchange={() => toggleRow(getId(row))}
                    aria-label={m.table_select_row()}
                  />
                </td>
              {/if}
              {#each columns as col (col.key)}
                <td style:text-align={col.align ?? 'left'}>
                  {@render cell(row, col)}
                </td>
              {/each}
            </tr>
          {/each}
        </tbody>
      </table>

      {#if sorted.length === 0}
        {#if empty}
          {@render empty()}
        {:else}
          <div class="dt-empty">
            <Inbox size={38} />
            <h3>{query ? m.table_no_results() : emptyTitle}</h3>
            <p>{query ? m.table_no_match({ query }) : emptyHint}</p>
          </div>
        {/if}
      {/if}
    {/if}
  </div>
  {/if}

  {#if sorted.length > pageSize}
    <div class="dt-footer">
      <span class="dt-range">
        {m.table_range({ start: rangeStart, end: rangeEnd, total: sorted.length })}
      </span>
      <div class="dt-pager">
        <button type="button" class="dt-page-btn" disabled={pageIndex === 0} onclick={() => (pageIndex = 0)} aria-label={m.table_first_page()}>
          <ChevronsLeft size={16} />
        </button>
        <button type="button" class="dt-page-btn" disabled={pageIndex === 0} onclick={() => (pageIndex -= 1)} aria-label={m.table_prev_page()}>
          <ChevronLeft size={16} />
        </button>
        <span class="dt-page-label">{pageIndex + 1} / {totalPages}</span>
        <button type="button" class="dt-page-btn" disabled={pageIndex >= totalPages - 1} onclick={() => (pageIndex += 1)} aria-label={m.table_next_page()}>
          <ChevronRight size={16} />
        </button>
        <button type="button" class="dt-page-btn" disabled={pageIndex >= totalPages - 1} onclick={() => (pageIndex = totalPages - 1)} aria-label={m.table_last_page()}>
          <ChevronsRight size={16} />
        </button>
      </div>
    </div>
  {/if}
</div>

<style>
  .dt {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .dt-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
  }

  .dt-toolbar-left,
  .dt-toolbar-right {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
    min-width: 0;
    max-width: 100%;
  }

  .dt-tabs {
    display: flex;
    max-width: 100%;
    overflow-x: auto;
    background: var(--glass-bg);
    border: 1px solid var(--glass-border);
    border-radius: var(--radius-full);
    padding: 3px;
    box-shadow: inset 0 1px 0 var(--glass-highlight);
  }

  .dt-tab {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 7px 16px;
    background: transparent;
    border: none;
    border-radius: var(--radius-full);
    color: var(--color-text-secondary);
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    transition: all var(--transition-fast);
  }

  .dt-tab:hover {
    color: var(--color-text-primary);
  }

  .dt-tab.active {
    background: var(--color-primary);
    color: var(--color-on-primary);
    box-shadow: 0 1px 3px color-mix(in srgb, var(--color-primary) 30%, transparent);
  }

  .dt-tab-count {
    font-size: 12px;
    opacity: 0.75;
  }

  .dt-search {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 14px;
    background: var(--glass-bg);
    border: 1px solid var(--glass-border);
    border-radius: var(--radius-full);
    color: var(--color-text-muted);
    min-width: 220px;
    box-shadow: inset 0 1px 0 var(--glass-highlight);
  }

  .dt-search:focus-within {
    border-color: var(--color-primary);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary) 10%, transparent);
  }

  .dt-search-input {
    background: none;
    border: none;
    color: var(--color-text-primary);
    font-size: 14px;
    outline: none;
    width: 100%;
  }

  .dt-search-input::placeholder {
    color: var(--color-text-muted);
  }

  .dt-bulkbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 10px 16px;
    background: var(--color-primary-50);
    border: 1px solid color-mix(in srgb, var(--color-primary) 25%, transparent);
    border-radius: var(--radius-full);
    animation: slideDown 160ms ease;
  }

  .dt-bulk-count {
    font-size: 13px;
    font-weight: 600;
    color: var(--color-primary);
  }

  .dt-bulk-actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .dt-bulk-clear {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 6px 12px;
    font-size: 13px;
    font-weight: 500;
    border: 1px solid var(--color-border);
    background: var(--color-bg-primary);
    border-radius: var(--radius-full);
    color: var(--color-text-secondary);
    cursor: pointer;
    transition: all var(--transition-fast);
  }

  .dt-bulk-clear:hover {
    color: var(--color-text-primary);
    border-color: var(--color-border-hover);
  }

  .dt-view-toggle {
    display: flex;
    gap: 2px;
    padding: 3px;
    background: var(--glass-bg);
    border: 1px solid var(--glass-border);
    border-radius: var(--radius-full);
    box-shadow: inset 0 1px 0 var(--glass-highlight);
  }

  .dt-view-btn {
    width: 32px;
    height: 30px;
    display: flex;
    align-items: center;
    justify-content: center;
    border: none;
    background: transparent;
    border-radius: var(--radius-full);
    color: var(--color-text-muted);
    cursor: pointer;
    transition: all var(--transition-fast);
  }

  .dt-view-btn:hover {
    color: var(--color-text-primary);
  }

  .dt-view-btn.active {
    background: var(--color-primary);
    color: var(--color-on-primary);
  }

  .dt-table-wrap {
    background: var(--glass-bg);
    border: 1px solid var(--glass-border);
    border-radius: var(--radius-2xl);
    overflow: auto;
    box-shadow: var(--glass-shadow), inset 0 1px 0 var(--glass-highlight);
  }

  .dt-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
    gap: 18px;
  }

  .dt-state {
    padding: 48px;
    text-align: center;
    color: var(--color-text-muted);
    font-size: 14px;
  }

  .dt-table {
    width: 100%;
    border-collapse: collapse;
  }

  .dt-table thead {
    background: var(--color-bg-tertiary);
    border-bottom: 1px solid var(--color-border);
    position: sticky;
    top: 0;
    z-index: 1;
  }

  .dt-table th {
    text-align: left;
    padding: 11px 16px;
    font-size: 12px;
    font-weight: 600;
    color: var(--color-text-muted);
    text-transform: uppercase;
    letter-spacing: 0.06em;
    white-space: nowrap;
  }

  .dt-sort {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    background: none;
    border: none;
    padding: 0;
    cursor: pointer;
    color: inherit;
    font: inherit;
    text-transform: inherit;
    letter-spacing: inherit;
  }

  .dt-sort:hover {
    color: var(--color-text-primary);
  }

  :global(.dt-sort-idle) {
    opacity: 0.4;
  }

  .dt-row {
    border-bottom: 1px solid var(--color-border);
    transition: background var(--transition-fast);
  }

  .dt-row:last-child {
    border-bottom: none;
  }

  .dt-row:hover {
    background: var(--glass-bg-hover);
  }

  .dt-row.selected {
    background: color-mix(in srgb, var(--color-primary) 6%, transparent);
  }

  .dt-table td {
    padding: 12px 16px;
    font-size: 14px;
    color: var(--color-text-secondary);
    vertical-align: middle;
  }

  .dt-checkbox-col {
    width: 44px;
    text-align: center;
    padding-left: 16px !important;
    padding-right: 0 !important;
  }

  .dt-checkbox {
    width: 16px;
    height: 16px;
    accent-color: var(--color-primary);
    cursor: pointer;
  }

  .dt-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    padding: 56px 40px;
    color: var(--color-text-muted);
  }

  .dt-empty h3 {
    font-size: 16px;
    font-weight: 600;
    color: var(--color-text-primary);
    margin: 14px 0 6px;
  }

  .dt-empty p {
    font-size: 14px;
    margin: 0;
  }

  .dt-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
  }

  .dt-range {
    font-size: 13px;
    color: var(--color-text-muted);
  }

  .dt-pager {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .dt-page-btn {
    width: 32px;
    height: 32px;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 1px solid var(--glass-border);
    background: var(--glass-bg);
    border-radius: var(--radius-full);
    color: var(--color-text-secondary);
    cursor: pointer;
    transition: all var(--transition-fast);
  }

  .dt-page-btn:hover:not(:disabled) {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .dt-page-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .dt-page-label {
    font-size: 13px;
    font-weight: 500;
    color: var(--color-text-secondary);
    padding: 0 10px;
    white-space: nowrap;
  }

  @keyframes slideDown {
    from {
      opacity: 0;
      transform: translateY(-6px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }
</style>
