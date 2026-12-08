<!--
  LIGHTFRAME — Ajouter une extension, façon WordPress.
  Onglets Mises en avant, Recommandées, Favorites ; la recherche porte sur toute la bibliothèque.
-->
<script lang="ts">
  import { page } from '$app/state';
  import { enhance } from '$app/forms';
  import { AppTopbar } from '#lib/components/app/index.js';
  import { CircleAlert, Loader2, Puzzle, Search, Star } from '#lib/components/icons.js';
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
  let query = $state('');
  let pendingId = $state<string | null>(null);
  let activatedName = $state<string | null>(null);

  let tabs = $derived([
    { id: 'featured' as const, label: m.extadd_tab_featured() },
    { id: 'recommended' as const, label: m.extadd_tab_recommended() },
    ...(data.favorites ? [{ id: 'favorites' as const, label: m.extadd_tab_favorites() }] : [])
  ]);

  let search = $derived(query.trim().toLocaleLowerCase());
  let visible = $derived(
    data.catalog.filter((entry) => {
      if (search) {
        return [entry.name, entry.description, entry.author].some((text) => text.toLocaleLowerCase().includes(search));
      }
      if (tab === 'featured') return entry.featured;
      if (tab === 'recommended') return entry.recommended;
      return data.favorites?.includes(entry.id) ?? false;
    })
  );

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
                {#if !entry.known}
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
              <span class="meta">{entry.known ? m.extp_built_in() : ''}</span>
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
