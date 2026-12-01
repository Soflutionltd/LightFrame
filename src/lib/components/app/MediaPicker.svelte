<!--
  LIGHTFRAME - Media Picker
  Reusable modal to pick an existing media item (returns its URL).
  Falls back to a small demo set when Supabase is not configured.
-->
<script lang="ts">
  import { Search, Image as ImageIcon, X, Check } from '#lib/components/icons.js';
  import { isSupabaseConfigured, getSiteMedia } from '#lib/supabase/index.js';
  import { m } from '#lib/paraglide/messages.js';

  let {
    open = false,
    siteId = '',
    onpick,
    onclose
  }: {
    open?: boolean;
    siteId?: string;
    onpick: (url: string) => void;
    onclose: () => void;
  } = $props();

  interface PickItem {
    id: string;
    name: string;
    url: string;
    folderId?: string | null;
  }

  interface PickFolder {
    id: string;
    parentId: string | null;
    name: string;
  }

  const DEMO_ITEMS: PickItem[] = [
    { id: 'd1', name: 'sculpture-1.jpg', url: 'https://images.unsplash.com/photo-1554188248-986adbb73be4?w=400&h=400&fit=crop' },
    { id: 'd2', name: 'toile-bleue.jpg', url: 'https://images.unsplash.com/photo-1549887534-1541e9326642?w=400&h=400&fit=crop' },
    { id: 'd3', name: 'abstrait.jpg', url: 'https://images.unsplash.com/photo-1500462918059-b1a0cb512f1d?w=400&h=400&fit=crop' },
    { id: 'd4', name: 'marbre.jpg', url: 'https://images.unsplash.com/photo-1578321272176-b7bbc0679853?w=400&h=400&fit=crop' },
    { id: 'd5', name: 'portrait.jpg', url: 'https://images.unsplash.com/photo-1531913764164-f85c52e6e654?w=400&h=400&fit=crop' },
    { id: 'd6', name: 'paysage.jpg', url: 'https://images.unsplash.com/photo-1490750967868-88aa4486c946?w=400&h=400&fit=crop' }
  ];

  let items = $state<PickItem[]>([]);
  let loading = $state(false);
  let loadError = $state(false);
  let query = $state('');
  let selected = $state<string | null>(null);
  let folders = $state<PickFolder[]>([]);
  /** '' : tous les dossiers ; sinon le dossier dont on montre le contenu direct. */
  let folderFilter = $state('');

  function folderPathOf(id: string): string {
    const names: string[] = [];
    let cursor: string | null = id;
    while (cursor && names.length <= folders.length) {
      const folder = folders.find((candidate) => candidate.id === cursor);
      if (!folder) break;
      names.unshift(folder.name);
      cursor = folder.parentId;
    }
    return names.join(' / ');
  }

  let folderChoices = $derived(
    folders.map((folder) => ({ id: folder.id, path: folderPathOf(folder.id) })).sort((a, b) => a.path.localeCompare(b.path))
  );

  // L'image choisie ne reste pas choisie si le dossier affiché ne la contient plus.
  $effect(() => {
    if (folderFilter && selected && items.find((i) => i.id === selected)?.folderId !== folderFilter) selected = null;
  });

  let filtered = $derived.by(() => {
    const pool = folderFilter ? items.filter((i) => i.folderId === folderFilter) : items;
    const q = query.trim().toLowerCase();
    if (!q) return pool;
    return pool.filter((i) => i.name.toLowerCase().includes(q));
  });

  async function loadItems() {
    // 1. Tente l'API serveur (R2 + D1). 503 = pas de R2 → fallback Supabase/démo.
    try {
      const res = await fetch(`/api/sites/${siteId}/media`);
      if (res.ok) {
        const body = (await res.json()) as {
          items: { id: string; original_name: string; url: string; type: string; folder_id?: string | null }[];
          folders?: PickFolder[];
        };
        const imgs = body.items
          .filter((m) => (m.type ?? '').startsWith('image'))
          .map((m) => ({ id: m.id, name: m.original_name, url: m.url, folderId: m.folder_id ?? null }));
        items = imgs;
        folders = body.folders ?? [];
        return;
      }
      if (res.status !== 503) {
        items = [];
        loadError = true;
        return;
      }
    } catch { /* fallback ci-dessous */ }

    if (!isSupabaseConfigured) {
      items = DEMO_ITEMS;
      return;
    }
    try {
      const rows = await getSiteMedia(siteId);
      const imgs = rows
        .filter((m) => (m.type ?? '').startsWith('image'))
        .map((m) => ({ id: m.id, name: m.original_name, url: m.url }));
      items = imgs;
    } catch {
      items = [];
      loadError = true;
    }
  }

  $effect(() => {
    if (!open) return;
    selected = null;
    query = '';
    folderFilter = '';
    loadError = false;
    loading = true;
    void loadItems().finally(() => {
      loading = false;
    });
  });

  function confirm() {
    const item = items.find((i) => i.id === selected);
    if (item) {
      onpick(item.url);
      onclose();
    }
  }
</script>

{#if open}
  <div
    class="mp-backdrop"
    role="presentation"
    onclick={(e) => {
      if (e.target === e.currentTarget) onclose();
    }}
    onkeydown={(e) => e.key === 'Escape' && onclose()}
  >
    <div class="mp-panel" role="dialog" tabindex="-1" aria-modal="true" aria-label={m.media_pick_aria()}>
      <div class="mp-head">
        <h2>{m.media_library()}</h2>
        <button type="button" class="mp-close" onclick={onclose} aria-label={m.common_close()}><X size={18} /></button>
      </div>

      <div class="mp-search">
        <Search size={16} />
        <input type="search" placeholder={m.media_search()} aria-label={m.media_search()} bind:value={query} />
        {#if folderChoices.length > 0}
          <select class="mp-folder" aria-label={m.media_folders_label()} bind:value={folderFilter}>
            <option value="">{m.media_folder_all()}</option>
            {#each folderChoices as choice (choice.id)}
              <option value={choice.id}>{choice.path}</option>
            {/each}
          </select>
        {/if}
      </div>

      <div class="mp-body">
        {#if loading}
          <div class="mp-state">{m.common_loading()}</div>
        {:else if filtered.length === 0}
          <div class="mp-state"><ImageIcon size={32} /><p>{loadError ? m.media_picker_failed() : m.media_picker_empty()}</p></div>
        {:else}
          <div class="mp-grid">
            {#each filtered as item (item.id)}
              <button
                type="button"
                class="mp-item"
                class:selected={selected === item.id}
                onclick={() => (selected = item.id)}
                ondblclick={() => { selected = item.id; confirm(); }}
                onkeydown={(e) => {
                  // Entrée sur une image la choisit d'un coup, comme un double-clic.
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  selected = item.id;
                  confirm();
                }}
              >
                <img src={item.url} alt={item.name} loading="lazy" />
                {#if selected === item.id}
                  <span class="mp-check"><Check size={14} /></span>
                {/if}
                <span class="mp-name">{item.name}</span>
              </button>
            {/each}
          </div>
        {/if}
      </div>

      <div class="mp-foot">
        <button type="button" class="btn btn-ghost" onclick={onclose}>{m.common_cancel()}</button>
        <button type="button" class="btn btn-primary" disabled={!selected} onclick={confirm}>
          {m.media_pick()}
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  .mp-backdrop {
    position: fixed;
    inset: 0;
    z-index: var(--z-modal);
    background: rgba(10, 12, 16, 0.32);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    animation: fadeIn 120ms ease;
  }

  .mp-panel {
    width: 100%;
    max-width: 720px;
    max-height: 80vh;
    display: flex;
    flex-direction: column;
    background: var(--glass-bg-active);
    border: 1px solid var(--glass-border);
    border-radius: var(--radius-2xl);
    box-shadow: var(--shadow-xl), inset 0 1px 0 var(--glass-highlight);
    overflow: hidden;
    -webkit-backdrop-filter: blur(40px) saturate(190%);
    backdrop-filter: blur(40px) saturate(190%);
  }

  .mp-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 18px 20px;
    border-bottom: 1px solid var(--color-border);
  }

  .mp-head h2 {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
  }

  .mp-close {
    width: 32px;
    height: 32px;
    display: flex;
    align-items: center;
    justify-content: center;
    border: none;
    background: transparent;
    border-radius: var(--radius-md);
    color: var(--color-text-muted);
    cursor: pointer;
  }

  .mp-close:hover {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .mp-search {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 16px 20px 4px;
    padding: 8px 14px;
    background: var(--color-bg-secondary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    color: var(--color-text-muted);
  }

  .mp-search input {
    flex: 1;
    background: none;
    border: none;
    outline: none;
    font-size: 14px;
    color: var(--color-text-primary);
  }

  .mp-folder {
    max-width: 45%;
    padding: 4px 8px;
    border: none;
    border-left: 1px solid var(--color-border);
    background: none;
    color: var(--color-text-primary);
    font: inherit;
    font-size: 13px;
  }

  .mp-body {
    flex: 1;
    overflow-y: auto;
    padding: 16px 20px;
  }

  .mp-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    padding: 48px;
    color: var(--color-text-muted);
    font-size: 14px;
  }

  .mp-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
    gap: 12px;
  }

  .mp-item {
    position: relative;
    border: 2px solid transparent;
    border-radius: var(--radius-md);
    overflow: hidden;
    cursor: pointer;
    background: var(--color-bg-tertiary);
    padding: 0;
    aspect-ratio: 1 / 1;
  }

  .mp-item img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .mp-item.selected {
    border-color: var(--color-primary);
  }

  .mp-check {
    position: absolute;
    top: 6px;
    right: 6px;
    width: 22px;
    height: 22px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--color-primary);
    color: var(--color-on-primary);
    border-radius: var(--radius-full);
  }

  .mp-name {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    padding: 4px 8px;
    font-size: 11px;
    color: #fff;
    background: linear-gradient(transparent, rgba(0, 0, 0, 0.7));
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    text-align: left;
  }

  .mp-foot {
    display: flex;
    justify-content: flex-end;
    gap: 10px;
    padding: 16px 20px;
    border-top: 1px solid var(--color-border);
  }

  .btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 9px 18px;
    border-radius: var(--radius-md);
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    border: none;
    transition: all var(--transition-fast);
  }

  .btn-primary {
    background: var(--color-primary);
    color: var(--color-on-primary);
  }

  .btn-primary:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .btn-ghost {
    background: transparent;
    color: var(--color-text-secondary);
    border: 1px solid var(--color-border);
  }

  @keyframes fadeIn {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }
</style>
