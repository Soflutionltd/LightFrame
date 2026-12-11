<!--
  LIGHTFRAME - Collections (schema builder)
-->
<script lang="ts">
  import { page } from '$app/state';
  import { invalidateAll } from '$app/navigation';
  import { AppTopbar } from '#lib/components/app/index.js';
  import type { Collection, CollectionField, CollectionItem } from '#lib/types/content.js';
  import {
    Plus,
    Layers,
    Trash2,
    List,
    PenSquare,
    ExternalLink,
    Loader2
  } from '#lib/components/icons.js';
  import { m } from '#lib/paraglide/messages.js';
  import { ui } from '#lib/stores/ui.svelte.js';

  let { data } = $props();
  let siteId = $derived(page.params.siteId ?? '');
  let useServerApi = $derived(Boolean(data.writable));

  type CollectionRow = Collection & { itemCount: number };

  const FIELD_TYPES: CollectionField['type'][] = [
    'text',
    'textarea',
    'number',
    'boolean',
    'image',
    'date',
    'select'
  ];

  const FIELD_TYPE_LABELS: Record<CollectionField['type'], () => string> = {
    text: m.coll_type_text,
    textarea: m.coll_type_textarea,
    number: m.coll_type_number,
    boolean: m.coll_type_boolean,
    image: m.coll_type_image,
    date: m.coll_type_date,
    select: m.coll_type_select,
    'rich-text': m.coll_type_rich_text
  };

  function slugify(value: string): string {
    return value
      .toLowerCase()
      .trim()
      .replace(/[^\w\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');
  }

  function demoCollections(sid: string): CollectionRow[] {
    const now = new Date().toISOString();
    return [
      {
        id: 'demo-collection-products',
        site_id: sid,
        name: 'Products',
        slug: 'products',
        description: '',
        fields: [
          { key: 'title', label: 'Title', type: 'text' },
          { key: 'price', label: 'Price', type: 'number' },
          { key: 'photo', label: 'Photo', type: 'image' }
        ],
        created_at: now,
        updated_at: now,
        itemCount: 24
      },
      {
        id: 'demo-collection-team',
        site_id: sid,
        name: 'Team',
        slug: 'team',
        description: '',
        fields: [
          { key: 'name', label: 'Name', type: 'text' },
          { key: 'bio', label: 'Bio', type: 'textarea' }
        ],
        created_at: now,
        updated_at: now,
        itemCount: 8
      }
    ];
  }

  function demoItemsForCollection(collectionId: string): CollectionItem[] {
    const now = new Date().toISOString();
    if (collectionId === 'demo-collection-products') {
      return [
        {
          id: 'demo-item-1',
          collection_id: collectionId,
          data: { title: 'Starter plan', price: 29, photo: '' },
          status: 'published',
          created_at: now,
          updated_at: now
        },
        {
          id: 'demo-item-2',
          collection_id: collectionId,
          data: { title: 'Pro plan', price: 79, photo: '' },
          status: 'draft',
          created_at: now,
          updated_at: now
        }
      ];
    }
    if (collectionId === 'demo-collection-team') {
      return [
        {
          id: 'demo-item-t1',
          collection_id: collectionId,
          data: { name: 'Alex Morgan', bio: 'Founder' },
          status: 'published',
          created_at: now,
          updated_at: now
        }
      ];
    }
    return [];
  }

  let collections = $state<CollectionRow[]>([]);
  let loading = $state(true);
  let loadError = $state('');

  let showNewForm = $state(false);
  let newName = $state('');
  let newSlug = $state('');
  let slugTouched = $state(false);
  let savingNew = $state(false);

  let editingFieldsId = $state<string | null>(null);
  let draftFields = $state<CollectionField[]>([]);
  let savingFields = $state(false);

  let newFieldKey = $state('');
  let newFieldLabel = $state('');
  let newFieldType = $state<CollectionField['type']>('text');

  let itemsPanelId = $state<string | null>(null);
  let itemsList = $state<CollectionItem[]>([]);
  let itemsLoading = $state(false);
  let newItemValues = $state<Record<string, string | boolean>>({});
  let savingItem = $state(false);
  let activeCollection = $derived(collections.find((c) => c.id === itemsPanelId) ?? null);
  let urlCollectionSlug = $derived(page.url.searchParams.get('collection')?.trim() ?? '');

  async function refreshCollections() {
    if (!siteId) return;
    loading = true;
    loadError = '';
    try {
      if (useServerApi) {
        const res = await fetch(`/api/sites/${siteId}/collections`);
        if (!res.ok) throw new Error();
        const body = (await res.json()) as { collections: Collection[] };
        collections = await Promise.all(
          body.collections.map(async (c) => {
            const detail = await fetch(`/api/sites/${siteId}/collections/${c.id}`);
            const items = detail.ok
              ? ((await detail.json()) as { items: CollectionItem[] }).items
              : [];
            return { ...c, itemCount: items.length };
          })
        );
      }
    } catch {
      loadError = m.coll_load_failed();
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    const id = siteId;
    if (!id) return;
    if (data.writable) {
      collections = ((data.collections ?? []) as Collection[]).map((c) => ({
        ...c,
        itemCount: 0
      }));
      loading = false;
      loadError = '';
      void refreshCollections();
      return;
    }
    collections = demoCollections(id);
    loading = false;
    loadError = '';
  });

  $effect(() => {
    if (!slugTouched && newName) {
      newSlug = slugify(newName);
    }
  });

  $effect(() => {
    if (!urlCollectionSlug || collections.length === 0) return;
    const match = collections.find((c) => c.slug === urlCollectionSlug);
    if (match && itemsPanelId !== match.id) {
      void openItemsPanel(match.id, true);
    }
  });

  async function openItemsPanel(collectionId: string, forceOpen = false) {
    itemsPanelId = !forceOpen && itemsPanelId === collectionId ? null : collectionId;
    newItemValues = {};
    if (!itemsPanelId) {
      itemsList = [];
      return;
    }
    if (useServerApi) {
      itemsLoading = true;
      try {
        const res = await fetch(`/api/sites/${siteId}/collections/${collectionId}`);
        if (!res.ok) throw new Error();
        itemsList = ((await res.json()) as { items: CollectionItem[] }).items;
      } catch {
        itemsList = [];
      } finally {
        itemsLoading = false;
      }
      return;
    }
    itemsList = demoItemsForCollection(collectionId);
  }

  async function toggleSidebarPin(c: CollectionRow) {
    const next = !c.in_sidebar;
    if (useServerApi) {
      try {
        const res = await fetch(`/api/sites/${siteId}/collections/${c.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ in_sidebar: next })
        });
        if (!res.ok) throw new Error();
        collections = collections.map((row) => (row.id === c.id ? { ...row, in_sidebar: next } : row));
        await invalidateAll();
      } catch {
        loadError = m.coll_fields_failed();
      }
      return;
    }
    collections = collections.map((row) => (row.id === c.id ? { ...row, in_sidebar: next } : row));
  }

  async function handleCreateItem(c: CollectionRow) {
    const payload: Record<string, unknown> = {};
    for (const field of c.fields) {
      const raw = newItemValues[field.key];
      if (field.type === 'boolean') payload[field.key] = Boolean(raw);
      else if (field.type === 'number') payload[field.key] = raw === undefined || raw === '' ? null : Number(raw);
      else payload[field.key] = typeof raw === 'string' ? raw : '';
    }
    if (c.fields.length === 0) {
      payload.title = typeof newItemValues.title === 'string' ? newItemValues.title : '';
    }
    if (useServerApi) {
      savingItem = true;
      try {
        const res = await fetch(`/api/sites/${siteId}/collections/${c.id}/items`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ data: payload, status: 'published' })
        });
        if (!res.ok) throw new Error();
        const created = (await res.json()) as CollectionItem;
        itemsList = [created, ...itemsList];
        collections = collections.map((row) => (row.id === c.id ? { ...row, itemCount: row.itemCount + 1 } : row));
        newItemValues = {};
      } catch {
        loadError = m.coll_item_save_failed();
      } finally {
        savingItem = false;
      }
      return;
    }
    const now = new Date().toISOString();
    itemsList = [{ id: crypto.randomUUID(), collection_id: c.id, data: payload, status: 'published', created_at: now, updated_at: now }, ...itemsList];
    newItemValues = {};
  }

  async function toggleItemStatus(c: CollectionRow, item: CollectionItem) {
    const nextStatus: CollectionItem['status'] = item.status === 'published' ? 'draft' : 'published';
    if (useServerApi) {
      try {
        const res = await fetch(`/api/sites/${siteId}/collections/${c.id}/items/${item.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ data: item.data, status: nextStatus })
        });
        if (!res.ok) throw new Error();
      } catch {
        loadError = m.coll_item_save_failed();
        return;
      }
    }
    itemsList = itemsList.map((row) => (row.id === item.id ? { ...row, status: nextStatus } : row));
  }

  async function handleDeleteItem(c: CollectionRow, item: CollectionItem) {
    if (useServerApi) {
      try {
        const res = await fetch(`/api/sites/${siteId}/collections/${c.id}/items/${item.id}`, { method: 'DELETE' });
        if (!res.ok) throw new Error();
      } catch {
        loadError = m.coll_item_delete_failed();
        return;
      }
    }
    itemsList = itemsList.filter((row) => row.id !== item.id);
    collections = collections.map((row) => (row.id === c.id ? { ...row, itemCount: Math.max(0, row.itemCount - 1) } : row));
  }

  function openFieldsEditor(c: CollectionRow) {
    editingFieldsId = c.id;
    draftFields = c.fields?.length ? [...c.fields] : [];
    newFieldKey = '';
    newFieldLabel = '';
    newFieldType = 'text';
    itemsPanelId = null;
  }

  function closeFieldsEditor() {
    editingFieldsId = null;
    draftFields = [];
  }

  async function saveFields(collectionId: string) {
    if (useServerApi) {
      savingFields = true;
      try {
        const res = await fetch(`/api/sites/${siteId}/collections/${collectionId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fields: draftFields })
        });
        if (!res.ok) throw new Error();
        await refreshCollections();
        closeFieldsEditor();
      } catch {
        loadError = m.coll_fields_failed();
      } finally {
        savingFields = false;
      }
      return;
    }
    collections = collections.map((c) =>
      c.id === collectionId ? { ...c, fields: [...draftFields], updated_at: new Date().toISOString() } : c
    );
    closeFieldsEditor();
  }

  function addDraftField() {
    const key = slugify(newFieldKey || newFieldLabel);
    if (!key) return;
    if (draftFields.some((f) => f.key === key)) return;
    draftFields = [
      ...draftFields,
      {
        key,
        label: newFieldLabel.trim() || key,
        type: newFieldType
      }
    ];
    newFieldKey = '';
    newFieldLabel = '';
    newFieldType = 'text';
  }

  function removeDraftField(key: string) {
    draftFields = draftFields.filter((f) => f.key !== key);
  }

  async function handleCreateCollection() {
    const name = newName.trim();
    const slug = (newSlug.trim() || slugify(name)).replace(/^-|-$/g, '');
    if (!name || !slug) return;
    if (useServerApi) {
      savingNew = true;
      try {
        const res = await fetch(`/api/sites/${siteId}/collections`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, slug, fields: [] })
        });
        if (!res.ok) throw new Error();
        await refreshCollections();
        showNewForm = false;
        newName = '';
        newSlug = '';
        slugTouched = false;
      } catch {
        loadError = m.coll_create_failed();
      } finally {
        savingNew = false;
      }
      return;
    }
    const now = new Date().toISOString();
    collections = [
      ...collections,
      {
        id: crypto.randomUUID(),
        site_id: siteId,
        name,
        slug,
        description: '',
        fields: [],
        created_at: now,
        updated_at: now,
        itemCount: 0
      }
    ];
    showNewForm = false;
    newName = '';
    newSlug = '';
    slugTouched = false;
  }

  async function handleDeleteCollection(c: CollectionRow) {
    if (!(await ui.confirm({ message: m.coll_delete_confirm({ name: c.name }), tone: 'danger' }))) return;
    if (useServerApi) {
      try {
        const res = await fetch(`/api/sites/${siteId}/collections/${c.id}`, { method: 'DELETE' });
        if (!res.ok) throw new Error();
        await refreshCollections();
        if (editingFieldsId === c.id) closeFieldsEditor();
        if (itemsPanelId === c.id) {
          itemsPanelId = null;
          itemsList = [];
        }
      } catch {
        loadError = m.coll_delete_failed();
      }
      return;
    }
    collections = collections.filter((x) => x.id !== c.id);
    if (editingFieldsId === c.id) closeFieldsEditor();
    if (itemsPanelId === c.id) {
      itemsPanelId = null;
      itemsList = [];
    }
  }
</script>

<svelte:head>
  <title>{m.nav_collections()} | Lightframe</title>
</svelte:head>

<AppTopbar title={m.nav_collections()} description={m.coll_description()} siteId={siteId} siteSlug={data.siteSlug} monoSite={data.monoSite} />

<div class="collections-page">
  <div class="toolbar">
    <a href="/app/sites/{siteId}/menus" class="toolbar-link">
      <ExternalLink size={14} />
      {m.coll_menus_link()}
    </a>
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
        {m.coll_new()}
      </button>
    </div>
  </div>

  {#if loadError}
    <div class="alert-error" role="alert">{loadError}</div>
  {/if}

  {#if showNewForm}
    <div class="card form-card">
      <h2 class="card-title">{m.coll_new()}</h2>
      <div class="form-grid">
        <div class="form-group">
          <label class="form-label" for="col-name">{m.common_name()}</label>
          <input
            id="col-name"
            class="form-input"
            type="text"
            bind:value={newName}
            placeholder={m.coll_name_placeholder()}
          />
        </div>
        <div class="form-group">
          <label class="form-label" for="col-slug">{m.common_slug()}</label>
          <input
            id="col-slug"
            class="form-input"
            type="text"
            bind:value={newSlug}
            oninput={() => (slugTouched = true)}
            placeholder="testimonials"
          />
        </div>
      </div>
      <div class="form-actions">
        <button type="button" class="btn btn-secondary" onclick={() => (showNewForm = false)}>{m.common_cancel()}</button>
        <button
          type="button"
          class="btn btn-primary"
          disabled={savingNew || !newName.trim()}
          onclick={handleCreateCollection}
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
  {:else if collections.length === 0}
    <div class="empty-card card">
      <Layers size={40} />
      <h3>{m.coll_empty_title()}</h3>
      <p>{m.coll_empty_hint()}</p>
      <button type="button" class="btn btn-primary" onclick={() => (showNewForm = true)}>
        <Plus size={18} />
        {m.coll_new()}
      </button>
    </div>
  {:else}
    <div class="cards-grid">
      {#each collections as c (c.id)}
        <article class="card collection-card">
          <div class="card-top">
            <div class="card-heading">
              <h2 class="collection-name">{c.name}</h2>
              <code class="slug">{c.slug}</code>
            </div>
            <div class="meta-row">
              <span class="meta-pill">{m.coll_n_fields({ count: c.fields?.length ?? 0 })}</span>
              <span class="meta-pill">{m.coll_n_items({ count: c.itemCount })}</span>
            </div>
          </div>
          <div class="card-actions">
            <button type="button" class="btn btn-secondary btn-sm" onclick={() => openFieldsEditor(c)}>
              <PenSquare size={16} />
              {m.coll_edit_fields()}
            </button>
            <button type="button" class="btn btn-secondary btn-sm" onclick={() => openItemsPanel(c.id)}>
              <List size={16} />
              {m.coll_view_items()}
            </button>
            <button
              type="button"
              class="btn btn-sm"
              class:btn-primary={Boolean(c.in_sidebar)}
              class:btn-secondary={!c.in_sidebar}
              aria-pressed={Boolean(c.in_sidebar)}
              onclick={() => toggleSidebarPin(c)}
            >
              {c.in_sidebar ? m.coll_pinned_sidebar() : m.coll_pin_sidebar()}
            </button>
            <button type="button" class="btn btn-danger btn-sm" onclick={() => handleDeleteCollection(c)}>
              <Trash2 size={16} />
              {m.common_delete()}
            </button>
          </div>
        </article>
      {/each}
    </div>
  {/if}

  {#if editingFieldsId}
    {@const edited = collections.find((x) => x.id === editingFieldsId)}
    {#if edited}
      <section class="card editor-panel">
        <div class="editor-head">
          <h2 class="card-title">{m.coll_fields_of({ name: edited.name })}</h2>
          <button type="button" class="btn btn-ghost btn-sm" onclick={closeFieldsEditor}>{m.common_close()}</button>
        </div>

        <ul class="field-list">
          {#each draftFields as field (field.key)}
            <li class="field-row">
              <div class="field-info">
                <span class="field-label">{field.label}</span>
                <code class="field-key">{field.key}</code>
              </div>
              <span class="type-badge">{FIELD_TYPE_LABELS[field.type]()}</span>
              <button
                type="button"
                class="icon-btn danger"
                title={m.coll_remove_field()}
                aria-label={m.coll_remove_field()}
                onclick={() => removeDraftField(field.key)}
              >
                <Trash2 size={16} />
              </button>
            </li>
          {/each}
        </ul>

        <div class="add-field">
          <h3 class="subsection-title">{m.coll_add_field()}</h3>
          <div class="form-grid three">
            <div class="form-group">
              <label class="form-label" for="nf-key">{m.coll_field_key()}</label>
              <input id="nf-key" class="form-input" type="text" bind:value={newFieldKey} placeholder={m.coll_key_placeholder()} />
            </div>
            <div class="form-group">
              <label class="form-label" for="nf-label">{m.coll_field_label()}</label>
              <input id="nf-label" class="form-input" type="text" bind:value={newFieldLabel} placeholder={m.coll_label_placeholder()} />
            </div>
            <div class="form-group">
              <label class="form-label" for="nf-type">{m.coll_field_type()}</label>
              <select id="nf-type" class="form-input" bind:value={newFieldType}>
                {#each FIELD_TYPES as t (t)}
                  <option value={t}>{FIELD_TYPE_LABELS[t]()}</option>
                {/each}
              </select>
            </div>
          </div>
          <button type="button" class="btn btn-secondary" onclick={addDraftField}>{m.coll_add_field()}</button>
        </div>

        <div class="form-actions">
          <button type="button" class="btn btn-primary" disabled={savingFields} onclick={() => saveFields(editingFieldsId!)}>
            {#if savingFields}
              <Loader2 size={18} class="spin" />
            {/if}
            {m.coll_save_fields()}
          </button>
        </div>
      </section>
    {/if}
  {/if}

  {#if itemsPanelId && activeCollection}
    <section class="card items-panel">
      <div class="editor-head">
        <h2 class="card-title">{activeCollection.name} · {m.coll_items()}</h2>
        <button type="button" class="btn btn-ghost btn-sm" onclick={() => openItemsPanel(itemsPanelId!)}>{m.common_close()}</button>
      </div>

      <form
        class="item-create-form"
        onsubmit={(e) => {
          e.preventDefault();
          void handleCreateItem(activeCollection);
        }}
      >
        <div class="form-grid">
          {#if activeCollection.fields.length === 0}
            <div class="form-group">
              <label class="form-label" for="new-item-title">{m.common_title()}</label>
              <input
                id="new-item-title"
                class="form-input"
                type="text"
                value={typeof newItemValues.title === 'string' ? newItemValues.title : ''}
                oninput={(e) => (newItemValues = { ...newItemValues, title: e.currentTarget.value })}
              />
            </div>
          {:else}
            {#each activeCollection.fields as field (field.key)}
              <div class="form-group">
                <label class="form-label" for={`new-item-${field.key}`}>{field.label}</label>
                {#if field.type === 'boolean'}
                  <input
                    id={`new-item-${field.key}`}
                    type="checkbox"
                    checked={Boolean(newItemValues[field.key])}
                    onchange={(e) => (newItemValues = { ...newItemValues, [field.key]: e.currentTarget.checked })}
                  />
                {:else if field.type === 'textarea'}
                  <textarea
                    id={`new-item-${field.key}`}
                    class="form-input"
                    rows="2"
                    value={typeof newItemValues[field.key] === 'string' ? (newItemValues[field.key] as string) : ''}
                    oninput={(e) => (newItemValues = { ...newItemValues, [field.key]: e.currentTarget.value })}
                  ></textarea>
                {:else}
                  <input
                    id={`new-item-${field.key}`}
                    class="form-input"
                    type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'}
                    value={typeof newItemValues[field.key] === 'string' ? (newItemValues[field.key] as string) : ''}
                    oninput={(e) => (newItemValues = { ...newItemValues, [field.key]: e.currentTarget.value })}
                  />
                {/if}
              </div>
            {/each}
          {/if}
        </div>
        <div class="form-actions">
          <button type="submit" class="btn btn-primary btn-sm" disabled={savingItem}>
            {#if savingItem}<Loader2 size={15} class="spin" />{:else}<Plus size={15} />{/if}
            {m.coll_add_item()}
          </button>
        </div>
      </form>

      {#if itemsLoading}
        <div class="loading-row">
          <Loader2 size={22} class="spin" />
        </div>
      {:else if itemsList.length === 0}
        <p class="muted">{m.coll_no_items()}</p>
      {:else}
        <div class="items-table-wrap">
          <table class="items-table">
            <thead>
              <tr>
                <th>{m.coll_col_data()}</th>
                <th>{m.common_status()}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {#each itemsList as row (row.id)}
                <tr>
                  <td><code class="json-preview">{JSON.stringify(row.data)}</code></td>
                  <td>
                    <button
                      type="button"
                      class="status-pill status-toggle"
                      class:pub={row.status === 'published'}
                      onclick={() => toggleItemStatus(activeCollection, row)}
                    >
                      {row.status === 'published' ? m.common_published() : m.common_draft()}
                    </button>
                  </td>
                  <td>
                    <button
                      type="button"
                      class="icon-btn danger"
                      aria-label={m.common_delete()}
                      onclick={() => handleDeleteItem(activeCollection, row)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </section>
  {/if}
</div>

<style>
  .collections-page {
    padding: 32px 24px;
    /* Pleine largeur, alignée sur la barre du haut ; plafonnée et centrée sur les très grands écrans. */
    width: 100%;
    max-width: 1680px;
    margin: 0 auto;
  }

  .item-create-form {
    margin-bottom: 20px;
    padding-bottom: 20px;
    border-bottom: 1px solid var(--color-border);
  }

  .status-toggle {
    border: none;
    cursor: pointer;
  }

  .toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 24px;
    flex-wrap: wrap;
  }

  .toolbar-link {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 14px;
    font-weight: 500;
    color: var(--color-text-secondary);
    text-decoration: none;
    transition: color var(--transition-fast);
  }

  .toolbar-link:hover {
    color: var(--color-primary);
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

  .form-grid.three {
    grid-template-columns: repeat(3, 1fr);
  }

  @media (max-width: 900px) {
    .form-grid.three {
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
    grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
    gap: 20px;
  }

  .collection-card {
    padding: 24px;
    display: flex;
    flex-direction: column;
    gap: 20px;
    min-width: 0;
  }

  .card-top {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .card-heading {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }

  .collection-name {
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
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .meta-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .meta-pill {
    font-size: 12px;
    font-weight: 500;
    padding: 4px 10px;
    border-radius: var(--radius-full);
    background: var(--color-bg-secondary);
    color: var(--color-text-secondary);
    border: 1px solid var(--color-border);
  }

  .card-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding-top: 4px;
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

  .field-list {
    list-style: none;
    margin: 0 0 24px;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .field-row {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px 14px;
    background: var(--color-bg-secondary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
  }

  .field-info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .field-label {
    font-size: 14px;
    font-weight: 500;
    color: var(--color-text-primary);
  }

  .field-key {
    font-size: 12px;
    color: var(--color-text-muted);
    font-family: var(--font-mono);
  }

  .type-badge {
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    padding: 4px 10px;
    border-radius: var(--radius-full);
    background: var(--color-primary-50);
    color: var(--color-primary);
  }

  .icon-btn {
    width: 36px;
    height: 36px;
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

  .icon-btn:hover {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .icon-btn.danger:hover {
    background: var(--color-error-bg);
    color: var(--color-error);
  }

  .add-field {
    padding-top: 8px;
    border-top: 1px solid var(--color-border);
    margin-bottom: 20px;
  }

  .subsection-title {
    font-size: 14px;
    font-weight: 600;
    margin: 0 0 16px 0;
    color: var(--color-text-primary);
  }

  .items-panel {
    margin-top: 24px;
    padding: 24px 28px;
  }

  .muted {
    margin: 0;
    font-size: 14px;
    color: var(--color-text-muted);
  }

  .items-table-wrap {
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    overflow: auto;
  }

  .items-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 13px;
  }

  .items-table th {
    text-align: left;
    padding: 10px 14px;
    background: var(--color-bg-secondary);
    color: var(--color-text-muted);
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    border-bottom: 1px solid var(--color-border);
  }

  .items-table td {
    padding: 12px 14px;
    border-bottom: 1px solid var(--color-border);
    vertical-align: top;
  }

  .items-table tr:last-child td {
    border-bottom: none;
  }

  .json-preview {
    display: block;
    max-width: 100%;
    white-space: pre-wrap;
    word-break: break-word;
    font-size: 12px;
    font-family: var(--font-mono);
    color: var(--color-text-secondary);
    margin: 0;
  }

  .status-pill {
    display: inline-block;
    padding: 4px 10px;
    border-radius: var(--radius-full);
    font-size: 12px;
    font-weight: 500;
    background: var(--color-bg-tertiary);
    color: var(--color-text-muted);
  }

  .status-pill.pub {
    background: var(--color-success-bg);
    color: var(--color-success);
  }
</style>
