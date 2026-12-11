<!--
  LIGHTFRAME — Ajouter une extension, façon WordPress.
  Onglets Mises en avant, Recommandées, Favorites ; la recherche porte sur toute la bibliothèque.
-->
<script lang="ts">
  import { page } from '$app/state';
  import { enhance } from '$app/forms';
  import { AppTopbar } from '#lib/components/app/index.js';
  import { CircleAlert, ExternalLink, Loader2, Puzzle, Search, Star } from '#lib/components/icons.js';
  import { CATALOG_CATEGORIES, type CatalogCategory, type CatalogTrustTier } from '#lib/extensions/catalog.js';
  import { hasExtension, isExtensionId } from '#lib/extensions/index.js';
  import { extensionHome, extensionIcon } from '#lib/extensions/admin.js';
  import { m } from '#lib/paraglide/messages.js';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  type Tab = 'featured' | 'recommended' | 'favorites';
  type Entry = PageData['catalog'][number];

  let siteId = $derived(page.params.siteId ?? '');
  let basePath = $derived(data.monoSite ? '/admin' : `/app/sites/${siteId}`);
  let tab = $state<Tab>('featured');
  let category = $state<'all' | CatalogCategory>('all');
  let sortBy = $state<'default' | 'popular' | 'top_rated'>('default');
  let query = $state('');
  let pendingId = $state<string | null>(null);
  let activatedName = $state<string | null>(null);

  let tabs = $derived([
    { id: 'featured' as const, label: m.extadd_tab_featured() },
    { id: 'recommended' as const, label: m.extadd_tab_recommended() },
    ...(data.favorites ? [{ id: 'favorites' as const, label: m.extadd_tab_favorites() }] : [])
  ]);

  function categoryLabel(cat: 'all' | CatalogCategory): string {
    switch (cat) {
      case 'commerce':
        return m.extadd_cat_commerce();
      case 'payments':
        return m.extadd_cat_payments();
      case 'marketing':
        return m.extadd_cat_marketing();
      case 'operations':
        return m.extadd_cat_operations();
      case 'vertical':
        return m.extadd_cat_vertical();
      case 'community':
        return m.extadd_cat_community();
      default:
        return m.extadd_cat_all();
    }
  }

  function trustLabel(tier?: CatalogTrustTier): string {
    if (tier === 'official') return m.extadd_trust_official();
    if (tier === 'verified') return m.extadd_trust_verified();
    if (tier === 'community') return m.extadd_trust_community();
    return '';
  }

  let search = $derived(query.trim().toLocaleLowerCase());
  let visible = $derived.by(() => {
    const list = data.catalog.filter((entry) => {
      if (category !== 'all' && entry.category !== category) return false;
      if (search) {
        return [entry.name, entry.description, entry.author].some((text) => text.toLocaleLowerCase().includes(search));
      }
      if (category !== 'all') return true;
      if (tab === 'featured') return entry.featured;
      if (tab === 'recommended') return entry.recommended;
      return data.favorites?.includes(entry.id) ?? false;
    });
    if (sortBy === 'popular') {
      return [...list].sort(
        (a, b) => (b.activeInstalls ?? 0) - (a.activeInstalls ?? 0) || (b.totalDownloads ?? 0) - (a.totalDownloads ?? 0)
      );
    }
    if (sortBy === 'top_rated') {
      return [...list].sort(
        (a, b) => (b.ratingAvg ?? -1) - (a.ratingAvg ?? -1) || (b.ratingCount ?? 0) - (a.ratingCount ?? 0)
      );
    }
    return list;
  });

  let emptyText = $derived(
    search
      ? m.extadd_empty_search({ query: query.trim() })
      : tab === 'featured'
        ? m.extadd_empty_featured()
        : tab === 'recommended'
          ? m.extadd_empty_recommended()
          : m.extadd_empty_favorites()
  );

  function isActive(entry: Entry): boolean {
    return isExtensionId(entry.id) && hasExtension(data.extensions, entry.id);
  }

  function selectTab(next: Tab) {
    tab = next;
    query = '';
  }
</script>

<svelte:head>
  <title>{m.nav_add_extension()} — Lightframe</title>
</svelte:head>

<AppTopbar
  title={m.nav_add_extension()}
  description={m.extadd_description()}
  {siteId}
  siteSlug={data.siteSlug}
  monoSite={data.monoSite}
/>

<div class="add-page">
  {#if form && 'message' in form && form.message}
    <p class="notice is-error" role="alert"><CircleAlert size={16} /> {form.message}</p>
  {:else if activatedName}
    <p class="notice is-success" role="status">{m.extadd_activated({ name: activatedName })}</p>
  {/if}

  {#if data.catalogError}
    <p class="notice is-error" role="alert"><CircleAlert size={16} /> {m.extadd_catalog_failed({ error: data.catalogError })}</p>
  {:else}
    {#if !data.canManage}
      <p class="notice">{m.extp_owner_only()}</p>
    {/if}

    <div class="toolbar">
      <nav class="tabs" aria-label={m.extadd_tabs_aria()}>
        {#each tabs as entry (entry.id)}
          <button
            type="button"
            class="tab"
            class:current={!search && tab === entry.id}
            aria-pressed={!search && tab === entry.id}
            onclick={() => selectTab(entry.id)}
          >
            {entry.label}
          </button>
        {/each}
      </nav>
      <label class="search">
        <span class="sr-only">{m.extadd_search_label()}</span>
        <Search size={16} />
        <input type="search" bind:value={query} placeholder={m.extadd_search_label()} />
      </label>
    </div>

    <div class="categories">
      <div class="cat-pills" role="group" aria-label={m.extadd_cat_aria()}>
        {#each (['all', ...CATALOG_CATEGORIES] as const) as cat (cat)}
          <button
            type="button"
            class="cat-pill"
            class:active={category === cat}
            onclick={() => (category = cat)}
          >
            {categoryLabel(cat)}
          </button>
        {/each}
      </div>
      <div class="cat-actions">
        <select class="sort-select" bind:value={sortBy} aria-label={m.extadd_sort_aria()}>
          <option value="default">{m.extadd_sort_default()}</option>
          <option value="popular">{m.extadd_sort_popular()}</option>
          <option value="top_rated">{m.extadd_sort_top_rated()}</option>
        </select>
        {#if data.directoryUrl}
          <a
            class="submit-link"
            href="{data.directoryUrl.replace(/\/$/, '')}/submit"
            target="_blank"
            rel="noopener noreferrer"
          >
            {m.extadd_submit_extension()}
            <ExternalLink size={14} aria-hidden="true" />
          </a>
        {/if}
      </div>
    </div>

    {#if visible.length === 0}
      <p class="empty">{emptyText}</p>
    {:else}
      <ul class="cards">
        {#each visible as entry (entry.id)}
          {@const active = isActive(entry)}
          {@const Icon = isExtensionId(entry.id) ? extensionIcon(entry.id) : Puzzle}
          {@const favorite = data.favorites?.includes(entry.id) ?? false}
          <li class="card">
            <div class="card-main">
              <span class="card-icon" aria-hidden="true"><Icon size={28} weight="duotone" /></span>
              <div class="card-body">
                <h2 class="card-name">{entry.name}</h2>
                <p class="card-desc">{entry.description}</p>
                <p class="card-author">{m.extadd_by({ author: entry.author })}</p>
              </div>
              <div class="card-action">
                {#if entry.status === 'coming_soon'}
                  <span class="badge-soon">{m.extadd_coming_soon()}</span>
                {:else if entry.kind === 'satellite' && entry.manifestUrl}
                  <a class="btn-secondary" href="{basePath}/extensions">{m.extadd_connect_satellite()}</a>
                {:else if !entry.known}
                  <span class="meta">{m.extadd_needs_newer()}</span>
                {:else if active && isExtensionId(entry.id)}
                  <div class="active-actions">
                    <a
                      class="btn-secondary"
                      href="{basePath}{extensionHome(entry.id)}"
                      aria-label={m.extp_open_aria({ name: entry.name })}
                    >
                      {m.extp_open()}
                    </a>
                    <span class="badge">{m.extp_active()}</span>
                  </div>
                {:else if data.canManage && data.writable}
                  <form
                    method="POST"
                    action="?/setExtension"
                    use:enhance={() => {
                      pendingId = entry.id;
                      activatedName = null;
                      return async ({ result, update }) => {
                        await update();
                        if (result.type === 'success') activatedName = entry.name;
                        pendingId = null;
                      };
                    }}
                  >
                    <input type="hidden" name="id" value={entry.id} />
                    <input type="hidden" name="enabled" value="1" />
                    <button class="btn-primary" type="submit" disabled={pendingId === entry.id} aria-label={m.extp_enable({ name: entry.name })}>
                      {#if pendingId === entry.id}<Loader2 size={14} class="spin" />{/if}
                      {m.appr_activate()}
                    </button>
                  </form>
                {:else}
                  <span class="meta">{m.extp_inactive()}</span>
                {/if}
              </div>
            </div>
            <div class="card-footer">
              <div class="footer-meta">
                <span class="meta">{entry.known ? m.extp_built_in() : entry.kind === 'satellite' ? m.extadd_satellite_label() : ''}</span>
                {#if trustLabel(entry.trustTier)}
                  <span class="trust-pill tier-{entry.trustTier}">{trustLabel(entry.trustTier)}</span>
                {/if}
                {#if entry.ratingAvg !== undefined && entry.ratingCount}
                  <span class="rating-pill">
                    <Star size={12} weight="fill" />
                    {entry.ratingAvg.toFixed(1)} ({entry.ratingCount})
                  </span>
                {/if}
                {#if (entry.activeInstalls ?? 0) > 0}
                  <span class="meta">{m.extadd_active_installs({ count: String(entry.activeInstalls) })}</span>
                {/if}
                {#if data.directoryUrl}
                  <a
                    class="reviews-link"
                    href="{data.directoryUrl.replace(/\/$/, '')}/{entry.id}"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {m.extadd_reviews_link()}
                  </a>
                {/if}
              </div>
              {#if data.favorites}
                <form method="POST" action="?/favorite" use:enhance>
                  <input type="hidden" name="id" value={entry.id} />
                  <input type="hidden" name="favorite" value={favorite ? '0' : '1'} />
                  <button
                    class="favorite"
                    class:on={favorite}
                    type="submit"
                    aria-pressed={favorite}
                    aria-label={favorite ? m.extadd_favorite_remove({ name: entry.name }) : m.extadd_favorite_add({ name: entry.name })}
                  >
                    <Star size={18} weight={favorite ? 'fill' : 'regular'} />
                  </button>
                </form>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</div>

<style>
  .add-page {
    padding: 24px;
    max-width: 1080px;
  }

  .categories {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin: 0 0 18px;
  }

  .cat-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .cat-pill {
    padding: 5px 11px;
    border-radius: 999px;
    border: 1px solid var(--color-border);
    background: var(--color-bg-primary);
    color: var(--color-text-secondary);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
  }

  .cat-pill.active {
    background: var(--color-text-primary);
    color: var(--color-bg-primary);
    border-color: var(--color-text-primary);
  }

  .cat-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }

  .sort-select {
    padding: 5px 10px;
    border-radius: 999px;
    border: 1px solid var(--color-border);
    background: var(--color-bg-primary);
    color: var(--color-text-secondary);
    font-size: 12px;
    font-weight: 500;
  }

  .rating-pill {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-size: 12px;
    font-weight: 600;
    color: #b45309;
  }

  .reviews-link {
    font-size: 12px;
    color: var(--color-text-secondary);
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .reviews-link:hover {
    color: var(--color-text-primary);
  }

  .submit-link {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 12px;
    font-weight: 500;
    color: var(--color-text-secondary);
    text-decoration: none;
  }

  .submit-link:hover {
    color: var(--color-text-primary);
  }

  .badge-soon {
    display: inline-flex;
    padding: 4px 10px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 500;
    background: color-mix(in srgb, #6b7280 14%, transparent);
    color: var(--color-text-secondary);
  }

  .footer-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .trust-pill {
    display: inline-flex;
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
  }

  .trust-pill.tier-official {
    background: color-mix(in srgb, #2563eb 12%, transparent);
    color: #1d4ed8;
  }

  .trust-pill.tier-verified {
    background: color-mix(in srgb, #16a34a 12%, transparent);
    color: #15803d;
  }

  .trust-pill.tier-community {
    background: color-mix(in srgb, #6b7280 14%, transparent);
    color: #4b5563;
  }

  .notice {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    margin: 0 0 16px;
    padding: 12px 16px;
    border-radius: var(--radius-xl);
    background: var(--color-bg-tertiary);
    font-size: 14px;
    line-height: 1.55;
    color: var(--color-text-secondary);
  }

  .notice.is-error {
    background: var(--color-error-bg);
    color: var(--color-error);
  }

  .notice.is-success {
    background: var(--color-success-bg);
    color: var(--color-success);
  }

  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin: 0 0 16px;
  }

  .tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }

  .tab {
    padding: 6px 12px;
    border: none;
    border-radius: var(--radius-full);
    background: transparent;
    font-size: 13px;
    font-weight: 600;
    color: var(--color-text-secondary);
    cursor: pointer;
  }

  .tab:hover {
    color: var(--color-text-primary);
  }

  .tab.current {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .search {
    display: flex;
    align-items: center;
    gap: 8px;
    width: min(320px, 100%);
    padding: 8px 12px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-bg-primary);
    color: var(--color-text-muted);
  }

  .search:focus-within {
    border-color: var(--color-primary);
  }

  .search input {
    flex: 1;
    min-width: 0;
    border: none;
    outline: none;
    background: transparent;
    font-size: 14px;
    color: var(--color-text-primary);
  }

  .empty {
    margin: 0;
    padding: 32px 16px;
    border: 1px dashed var(--color-border);
    border-radius: var(--radius-xl);
    text-align: center;
    font-size: 14px;
    color: var(--color-text-muted);
  }

  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 440px), 1fr));
    gap: 16px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .card {
    display: flex;
    flex-direction: column;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-xl);
    background: var(--color-bg-primary);
  }

  .card-main {
    display: flex;
    align-items: flex-start;
    gap: 16px;
    flex: 1;
    padding: 20px;
  }

  .card-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    width: 56px;
    height: 56px;
    border-radius: var(--radius-lg);
    background: var(--color-bg-tertiary);
    color: var(--color-text-secondary);
  }

  .card-body {
    flex: 1;
    min-width: 0;
  }

  .card-name {
    margin: 0 0 6px;
    font-size: 16px;
    font-weight: 650;
    color: var(--color-text-primary);
  }

  .card-desc {
    margin: 0 0 8px;
    font-size: 14px;
    line-height: 1.55;
    color: var(--color-text-secondary);
  }

  .card-author {
    margin: 0;
    font-size: 13px;
    color: var(--color-text-muted);
  }

  .card-action {
    flex-shrink: 0;
    max-width: 160px;
    text-align: right;
  }

  .card-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 20px;
    border-top: 1px solid var(--color-border);
    background: var(--color-bg-secondary);
    border-radius: 0 0 var(--radius-xl) var(--radius-xl);
  }

  .meta {
    font-size: 13px;
    color: var(--color-text-muted);
  }

  .badge {
    display: inline-block;
    padding: 4px 10px;
    border-radius: var(--radius-full);
    background: var(--color-success-bg);
    font-size: 13px;
    font-weight: 600;
    color: var(--color-success);
  }

  .active-actions {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 8px;
  }

  .btn-secondary {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 7px 14px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-bg-primary);
    color: var(--color-text-primary);
    font-size: 13.5px;
    font-weight: 600;
    text-decoration: none;
  }

  .btn-secondary:hover {
    border-color: var(--color-text-muted);
  }

  .btn-primary {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 8px 16px;
    border: none;
    border-radius: var(--radius-md);
    background: var(--color-primary);
    color: var(--color-on-primary);
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
  }

  .btn-primary:disabled {
    opacity: 0.6;
    cursor: progress;
  }

  .favorite {
    display: flex;
    padding: 4px;
    border: none;
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--color-text-muted);
    cursor: pointer;
  }

  .favorite:hover,
  .favorite.on {
    color: var(--color-warning);
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }

  @media (max-width: 768px) {
    .add-page {
      padding: 12px;
    }

    .card-main {
      flex-wrap: wrap;
    }

    .card-action {
      max-width: none;
      width: 100%;
      text-align: left;
    }
  }
</style>
