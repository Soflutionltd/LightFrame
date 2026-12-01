<!--
  LIGHTFRAME - Navigation menus
-->
<script lang="ts">
  import { page } from '$app/state';
  import { AppTopbar, SettingsPublishBar } from '#lib/components/app/index.js';
  import { isSupabaseConfigured } from '#lib/supabase/index.js';
  import {
    getSiteMenus,
    createMenu,
    updateMenu,
    deleteMenu,
    type Menu,
    type MenuItem
  } from '#lib/supabase/menus.js';
  import { Plus, Trash2, ChevronUp, ChevronDown, Loader2, Menu as MenuIcon } from '#lib/components/icons.js';
  import { m } from '#lib/paraglide/messages.js';

  let { data } = $props();
  let siteId = $derived(page.params.siteId ?? '');
  let useServerApi = $derived(Boolean(data.writable));
  let saveCount = $state(0);

  type MenuRow = Menu & { itemCount: number };

  function slugify(value: string): string {
    return value
      .toLowerCase()
      .trim()
      .replace(/[^\w\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');
  }

  function demoMenus(sid: string): MenuRow[] {
    const now = new Date().toISOString();
    const headerItems: MenuItem[] = [
      { id: 'h1', label: 'Home', url: '/' },
      { id: 'h2', label: 'Services', url: '/services' },
      { id: 'h3', label: 'Blog', url: '/blog' },
      { id: 'h4', label: 'Contact', url: '/contact' }
    ];
    const footerItems: MenuItem[] = [
      { id: 'f1', label: 'Home', url: '/' },
      { id: 'f2', label: 'About', url: '/about' },
      { id: 'f3', label: 'Careers', url: '/careers' },
      { id: 'f4', label: 'Legal', url: '/legal' },
      { id: 'f5', label: 'Privacy', url: '/privacy' },
      { id: 'f6', label: 'Support', url: '/support' }
    ];
    return [
      {
        id: 'demo-menu-header',
        site_id: sid,
        name: 'Header',
        slug: 'header',
        items: headerItems,
        created_at: now,
        updated_at: now,
        itemCount: headerItems.length
      },
      {
        id: 'demo-menu-footer',
        site_id: sid,
        name: 'Footer',
        slug: 'footer',
        items: footerItems,
        created_at: now,
        updated_at: now,
        itemCount: footerItems.length
      }
    ];
  }

  let menus = $state<MenuRow[]>([]);
  let loading = $state(true);
  let loadError = $state('');

  let showNewForm = $state(false);
  let newName = $state('');
  let newSlug = $state('');
  let slugTouched = $state(false);
  let savingNew = $state(false);

  let editingMenuId = $state<string | null>(null);
  let draftItems = $state<MenuItem[]>([]);
  let savingItems = $state(false);

  async function refreshMenus() {
    if (!siteId) return;
    loading = true;
    loadError = '';
    try {
      if (useServerApi) {
        const res = await fetch(`/api/sites/${siteId}/menus`);
        if (!res.ok) throw new Error('Failed to load menus');
        const body = (await res.json()) as { menus: Menu[] };
        menus = body.menus.map((menu) => ({
          ...menu,
          itemCount: menu.items?.length ?? 0
        }));
        return;
      }
      if (!isSupabaseConfigured) return;
      const raw = await getSiteMenus(siteId);
      menus = raw.map((menu) => ({
        ...menu,
        itemCount: menu.items?.length ?? 0
      }));
    } catch {
      loadError = m.menus_load_failed();
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    const id = siteId;
    if (!id) return;
    if (data.writable) {
      menus = ((data.menus ?? []) as Menu[]).map((menu) => ({
        ...menu,
        itemCount: menu.items?.length ?? 0
      }));
      loading = false;
      loadError = '';
      return;
    }
    if (!isSupabaseConfigured) {
      menus = demoMenus(id);
      loading = false;
      loadError = '';
      return;
    }
    void refreshMenus();
  });

  $effect(() => {
    if (!slugTouched && newName) {
      newSlug = slugify(newName);
    }
  });

  function openEditor(menu: MenuRow) {
    editingMenuId = menu.id;
    draftItems = (menu.items ?? []).map((it) => ({
      ...it,
      id: it.id || crypto.randomUUID(),
      children: (it.children ?? []).map((child) => ({ ...child, id: child.id || crypto.randomUUID() }))
    }));
  }

  function closeEditor() {
    editingMenuId = null;
    draftItems = [];
  }

  function moveItem(index: number, delta: number) {
    const next = index + delta;
    if (next < 0 || next >= draftItems.length) return;
    const copy = [...draftItems];
    const tmp = copy[index];
    copy[index] = copy[next];
    copy[next] = tmp;
    draftItems = copy;
  }

  function addItem() {
    draftItems = [
      ...draftItems,
      { id: crypto.randomUUID(), label: m.menus_new_link(), url: '/' }
    ];
  }

  function removeItem(id: string) {
    draftItems = draftItems.filter((i) => i.id !== id);
  }

  /** Remplace les sous-liens d'un lien, sans toucher aux autres. */
  function setChildren(parentId: string, update: (children: MenuItem[]) => MenuItem[]) {
    draftItems = draftItems.map((item) => (item.id === parentId ? { ...item, children: update(item.children ?? []) } : item));
  }

  function addChild(parentId: string) {
    setChildren(parentId, (children) => [...children, { id: crypto.randomUUID(), label: m.menus_new_link(), url: '/' }]);
  }

  function removeChild(parentId: string, childId: string) {
    setChildren(parentId, (children) => children.filter((child) => child.id !== childId));
  }

  function moveChild(parentId: string, index: number, delta: number) {
    setChildren(parentId, (children) => {
      const next = index + delta;
      if (next < 0 || next >= children.length) return children;
      const copy = [...children];
      [copy[index], copy[next]] = [copy[next], copy[index]];
      return copy;
    });
  }

  /** Liens à enregistrer : un lien sans sous-lien ne garde pas de liste vide. */
  function itemsToSave(): MenuItem[] {
    return draftItems.map(({ children, ...item }) => (children?.length ? { ...item, children } : item));
  }

  async function saveItems(menuId: string) {
    if (useServerApi) {
      savingItems = true;
      try {
        const res = await fetch(`/api/sites/${siteId}/menus/${menuId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: itemsToSave() })
        });
        if (res.status === 400) {
          // Lien refusé : le serveur dit lequel, le menu reste ouvert pour le corriger.
          loadError = ((await res.json()) as { message: string }).message;
          return;
        }
        if (!res.ok) throw new Error();
        await refreshMenus();
        saveCount += 1;
        closeEditor();
      } catch {
        loadError = m.menus_save_failed();
      } finally {
        savingItems = false;
      }
      return;
    }
    if (!isSupabaseConfigured) {
      menus = menus.map((menu) =>
        menu.id === menuId
          ? { ...menu, items: itemsToSave(), itemCount: draftItems.length, updated_at: new Date().toISOString() }
          : menu
      );
      closeEditor();
      return;
    }
    savingItems = true;
    try {
      await updateMenu(menuId, itemsToSave());
      await refreshMenus();
      closeEditor();
    } catch {
      loadError = m.menus_save_failed();
    } finally {
      savingItems = false;
    }
  }

  async function handleCreateMenu() {
    const name = newName.trim();
    const slug = (newSlug.trim() || slugify(name)).replace(/^-|-$/g, '');
    if (!name || !slug) return;
    if (useServerApi) {
      savingNew = true;
      try {
        const res = await fetch(`/api/sites/${siteId}/menus`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, slug, items: [] })
        });
        if (!res.ok) throw new Error();
        await refreshMenus();
        showNewForm = false;
        newName = '';
        newSlug = '';
        slugTouched = false;
      } catch {
        loadError = m.menus_create_failed();
      } finally {
        savingNew = false;
      }
      return;
    }
    if (!isSupabaseConfigured) {
      const now = new Date().toISOString();
      menus = [
        ...menus,
        {
          id: crypto.randomUUID(),
          site_id: siteId,
          name,
          slug,
          items: [],
          created_at: now,
          updated_at: now,
          itemCount: 0
        }
      ];
      showNewForm = false;
      newName = '';
      newSlug = '';
      slugTouched = false;
      return;
    }
    savingNew = true;
    try {
      await createMenu(siteId, name, slug, []);
      await refreshMenus();
      showNewForm = false;
      newName = '';
      newSlug = '';
      slugTouched = false;
    } catch {
      loadError = m.menus_create_failed();
    } finally {
      savingNew = false;
    }
  }

  async function handleDeleteMenu(menu: MenuRow) {
    if (!confirm(m.menus_delete_confirm({ name: menu.name }))) return;
    if (useServerApi) {
      try {
        const res = await fetch(`/api/sites/${siteId}/menus/${menu.id}`, { method: 'DELETE' });
        if (!res.ok) throw new Error();
        await refreshMenus();
        if (editingMenuId === menu.id) closeEditor();
      } catch {
        loadError = m.menus_delete_failed();
      }
      return;
    }
    if (!isSupabaseConfigured) {
      menus = menus.filter((x) => x.id !== menu.id);
      if (editingMenuId === menu.id) closeEditor();
      return;
    }
    try {
      await deleteMenu(menu.id);
      await refreshMenus();
      if (editingMenuId === menu.id) closeEditor();
    } catch {
      loadError = m.menus_delete_failed();
    }
  }
</script>

<svelte:head>
  <title>{m.nav_menus()} | Lightframe</title>
</svelte:head>

<AppTopbar title={m.nav_menus()} description={m.menus_description()} siteId={siteId} siteSlug={data.siteSlug} />

{#if useServerApi}
  <SettingsPublishBar
    {siteId}
    refreshKey={saveCount}
    previewHref={data.monoSite ? '/?lf-preview=1' : null}
  />
{/if}

<div class="menus-page">
  <div class="toolbar">
    <div class="toolbar-actions">
      <button
        type="button"
        class="btn btn-primary"
        onclick={() => {
          showNewForm = !showNewForm;
          if (showNewForm) {
            newName = '';
            newSlug = '';
            slugTouched = false;
          }
        }}
      >
        <Plus size={18} />
        {m.menus_new()}
      </button>
    </div>
  </div>

  {#if loadError}
    <div class="alert-error" role="alert">{loadError}</div>
  {/if}

  {#if showNewForm}
    <div class="card form-card">
      <h2 class="card-title">{m.menus_new()}</h2>
      <div class="form-grid">
        <div class="form-group">
          <label class="form-label" for="menu-name">{m.common_name()}</label>
          <input
            id="menu-name"
            class="form-input"
            type="text"
            bind:value={newName}
            placeholder={m.menus_name_placeholder()}
          />
        </div>
        <div class="form-group">
          <label class="form-label" for="menu-slug">{m.common_slug()}</label>
          <input
            id="menu-slug"
            class="form-input"
            type="text"
            bind:value={newSlug}
            oninput={() => (slugTouched = true)}
            placeholder="header"
          />
        </div>
      </div>
      <div class="form-actions">
        <button type="button" class="btn btn-secondary" onclick={() => (showNewForm = false)}>{m.common_cancel()}</button>
        <button
          type="button"
          class="btn btn-primary"
          disabled={savingNew || !newName.trim()}
          onclick={handleCreateMenu}
        >
          {#if savingNew}
            <Loader2 size={18} class="spin" />
          {/if}
          {m.menus_create()}
        </button>
      </div>
    </div>
  {/if}

  {#if loading}
    <div class="loading-row">
      <Loader2 size={24} class="spin" />
      <span>{m.common_loading()}</span>
    </div>
  {:else if menus.length === 0}
    <div class="empty-card card">
      <MenuIcon size={40} />
      <h3>{m.menus_empty_title()}</h3>
      <p>{m.menus_empty_hint()}</p>
      <button type="button" class="btn btn-primary" onclick={() => (showNewForm = true)}>
        <Plus size={18} />
        {m.menus_new()}
      </button>
    </div>
  {:else}
    <div class="cards-grid">
      {#each menus as menu (menu.id)}
        <article class="card menu-card">
          <div class="card-top">
            <h2 class="menu-name">{menu.name}</h2>
            <code class="slug">{menu.slug}</code>
            <span class="meta-pill">{m.menus_n_links({ count: menu.itemCount })}</span>
          </div>
          <div class="card-actions">
            <button type="button" class="btn btn-secondary btn-sm" onclick={() => openEditor(menu)}>{m.common_edit()}</button>
            <button type="button" class="btn btn-danger btn-sm" onclick={() => handleDeleteMenu(menu)}>
              <Trash2 size={16} />
              {m.common_delete()}
            </button>
          </div>
        </article>
      {/each}
    </div>
  {/if}

  {#if editingMenuId}
    {@const current = menus.find((x) => x.id === editingMenuId)}
    {#if current}
      <section class="card editor-panel">
        <div class="editor-head">
          <h2 class="card-title">{m.menus_links_of({ name: current.name })}</h2>
          <button type="button" class="btn btn-ghost btn-sm" onclick={closeEditor}>{m.common_close()}</button>
        </div>

        <ul class="item-list">
          {#each draftItems as item, idx (item.id)}
            <li class="item">
              <div class="item-row">
              <div class="reorder">
                <button
                  type="button"
                  class="icon-btn"
                  title={m.menus_move_up()}
                  aria-label={m.menus_move_up()}
                  disabled={idx === 0}
                  onclick={() => moveItem(idx, -1)}
                >
                  <ChevronUp size={18} />
                </button>
                <button
                  type="button"
                  class="icon-btn"
                  title={m.menus_move_down()}
                  aria-label={m.menus_move_down()}
                  disabled={idx === draftItems.length - 1}
                  onclick={() => moveItem(idx, 1)}
                >
                  <ChevronDown size={18} />
                </button>
              </div>
              <div class="inputs">
                <label class="sr-only" for="label-{item.id}">{m.menus_link_label()}</label>
                <input
                  id="label-{item.id}"
                  class="form-input"
                  type="text"
                  bind:value={item.label}
                />
                <label class="sr-only" for="url-{item.id}">{m.menus_link_url()}</label>
                <input id="url-{item.id}" class="form-input" type="text" bind:value={item.url} placeholder="/page" />
              </div>
              <button type="button" class="icon-btn danger" title={m.menus_remove_link()} aria-label={m.menus_remove_link()} onclick={() => removeItem(item.id)}>
                <Trash2 size={16} />
              </button>
              </div>

              {#if item.children?.length}
                <ul class="sub-list">
                  {#each item.children as child, childIdx (child.id)}
                    <li class="item-row sub-row">
                      <div class="reorder">
                        <button
                          type="button"
                          class="icon-btn"
                          title={m.menus_move_up()}
                          aria-label={m.menus_move_up()}
                          disabled={childIdx === 0}
                          onclick={() => moveChild(item.id, childIdx, -1)}
                        >
                          <ChevronUp size={18} />
                        </button>
                        <button
                          type="button"
                          class="icon-btn"
                          title={m.menus_move_down()}
                          aria-label={m.menus_move_down()}
                          disabled={childIdx === item.children.length - 1}
                          onclick={() => moveChild(item.id, childIdx, 1)}
                        >
                          <ChevronDown size={18} />
                        </button>
                      </div>
                      <div class="inputs">
                        <label class="sr-only" for="label-{child.id}">{m.menus_link_label()}</label>
                        <input id="label-{child.id}" class="form-input" type="text" bind:value={child.label} />
                        <label class="sr-only" for="url-{child.id}">{m.menus_link_url()}</label>
                        <input id="url-{child.id}" class="form-input" type="text" bind:value={child.url} placeholder="/page" />
                      </div>
                      <button
                        type="button"
                        class="icon-btn danger"
                        title={m.menus_remove_link()}
                        aria-label={m.menus_remove_link()}
                        onclick={() => removeChild(item.id, child.id)}
                      >
                        <Trash2 size={16} />
                      </button>
                    </li>
                  {/each}
                </ul>
              {/if}

              <button type="button" class="btn btn-ghost btn-sm sub-add" onclick={() => addChild(item.id)}>
                <Plus size={14} />
                {m.menus_add_sublink()}
              </button>
            </li>
          {/each}
        </ul>

        <button type="button" class="btn btn-secondary" onclick={addItem}>
          <Plus size={16} />
          {m.menus_add_link()}
        </button>

        <div class="form-actions">
          <button
            type="button"
            class="btn btn-primary"
            disabled={savingItems}
            onclick={() => saveItems(editingMenuId!)}
          >
            {#if savingItems}
              <Loader2 size={18} class="spin" />
            {/if}
            {m.common_save()}
          </button>
        </div>
      </section>
    {/if}
  {/if}
</div>

<style>
  .menus-page {
    padding: 32px;
    max-width: 1200px;
  }

  .toolbar {
    display: flex;
    justify-content: flex-end;
    margin-bottom: 24px;
  }

  .toolbar-actions {
    display: flex;
    gap: 12px;
  }

  .alert-error {
    padding: 12px 16px;
    margin-bottom: 20px;
    border-radius: var(--radius-md);
    background: var(--color-error-bg);
    color: var(--color-error);
    font-size: 14px;
    border: 1px solid rgba(239, 68, 68, 0.2);
  }

  .card {
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-xs);
  }

  .form-card {
    padding: 24px 28px;
    margin-bottom: 24px;
  }

  .card-title {
    font-size: 18px;
    font-weight: 600;
    margin: 0 0 20px 0;
    color: var(--color-text-primary);
  }

  .form-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 20px;
  }

  @media (max-width: 640px) {
    .form-grid {
      grid-template-columns: 1fr;
    }
  }

  .form-group {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .form-label {
    font-size: 14px;
    font-weight: 500;
    color: var(--color-text-primary);
  }

  .form-input {
    width: 100%;
    padding: 10px 14px;
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    color: var(--color-text-primary);
    font-size: 14px;
    outline: none;
    transition: all var(--transition-fast);
    box-shadow: var(--shadow-xs);
    font-family: var(--font-sans);
    min-width: 0;
  }

  .form-input:focus {
    border-color: var(--color-primary);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary) 10%, transparent);
  }

  .form-actions {
    display: flex;
    justify-content: flex-end;
    gap: 12px;
    margin-top: 20px;
    padding-top: 20px;
    border-top: 1px solid var(--color-border);
  }

  .loading-row {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 40px;
    justify-content: center;
    color: var(--color-text-muted);
    font-size: 14px;
  }

  :global(.spin) {
    animation: spin 0.7s linear infinite;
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
    padding: 56px 32px;
    color: var(--color-text-muted);
  }

  .empty-card h3 {
    margin: 16px 0 8px;
    font-size: 16px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .empty-card p {
    margin: 0 0 24px;
    font-size: 14px;
  }

  .cards-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
    gap: 20px;
  }

  .menu-card {
    padding: 24px;
    display: flex;
    flex-direction: column;
    gap: 18px;
    min-width: 0;
  }

  .card-top {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
  }

  .menu-name {
    margin: 0;
    font-size: 17px;
    font-weight: 600;
    color: var(--color-text-primary);
    letter-spacing: -0.02em;
  }

  .slug {
    font-size: 13px;
    color: var(--color-text-muted);
    background: var(--color-bg-tertiary);
    padding: 4px 10px;
    border-radius: var(--radius-sm);
    font-family: var(--font-mono);
    width: fit-content;
  }

  .meta-pill {
    font-size: 12px;
    font-weight: 500;
    padding: 4px 10px;
    border-radius: var(--radius-full);
    background: var(--color-bg-secondary);
    color: var(--color-text-secondary);
    border: 1px solid var(--color-border);
    width: fit-content;
  }

  .card-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .btn-sm {
    padding: 8px 14px;
    font-size: 13px;
  }

  .editor-panel {
    margin-top: 28px;
    padding: 28px 32px;
  }

  .editor-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 20px;
  }

  .editor-head .card-title {
    margin: 0;
  }

  .item-list {
    list-style: none;
    margin: 0 0 20px;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .item-row {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px 14px;
    background: var(--color-bg-secondary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    min-width: 0;
  }

  .item {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }

  .sub-list {
    list-style: none;
    margin: 0;
    padding: 0 0 0 46px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .sub-row {
    background: var(--color-bg-primary);
  }

  .sub-add {
    align-self: flex-start;
    margin-left: 46px;
  }

  .reorder {
    display: flex;
    flex-direction: column;
    gap: 2px;
    flex-shrink: 0;
  }

  .inputs {
    flex: 1;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
    min-width: 0;
  }

  @media (max-width: 720px) {
    .inputs {
      grid-template-columns: 1fr;
    }
  }

  .icon-btn {
    width: 34px;
    height: 34px;
    display: flex;
    align-items: center;
    justify-content: center;
    border: none;
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--color-text-muted);
    cursor: pointer;
    transition: all var(--transition-fast);
  }

  .icon-btn:hover:not(:disabled) {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .icon-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }

  .icon-btn.danger:hover {
    background: var(--color-error-bg);
    color: var(--color-error);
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
</style>
