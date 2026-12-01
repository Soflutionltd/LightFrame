<!--
  LIGHTFRAME - Media Library
  Upload and manage media files (like WordPress Media)
-->
<script lang="ts">
  import { page } from '$app/state';
  import { invalidateAll } from '$app/navigation';
  import { browser } from '$app/env';
  import { onMount } from 'svelte';
  import { AppTopbar } from '#lib/components/app/index.js';
  import {
    Upload, Image, Film, FileText, MoreHorizontal,
    Trash2, Copy, Download, Grid, List, Search,
    Filter, Plus, Sparkles, Loader2, Info,
    Folder, FolderPlus, ChevronRight, Edit, Check, X
  } from '#lib/components/icons.js';
  import { isSupabaseConfigured, getSiteMedia, uploadFile, deleteMedia as deleteMediaApi } from '#lib/supabase/index.js';
  import { ui } from '#lib/stores/ui.svelte.js';
  import type { MediaItemRecord } from '#lib/db/types.js';
  import { fileSize, relativeTime } from '#lib/i18n.js';
  import { m } from '#lib/paraglide/messages.js';
  import { appendVariants, buildVariants, canResize, optimizeImage } from '#lib/utils/image-optimize.js';
  import { VARIANT_LADDER } from '#lib/utils/responsive-image.js';
  import { untrack } from 'svelte';

  /** Dossier de la médiathèque : un classement, qui ne change l'adresse d'aucun fichier. */
  interface MediaFolderView {
    id: string;
    parentId: string | null;
    name: string;
  }

  /** Type des fichiers glissés d'une carte vers un dossier (à ne pas confondre avec un envoi). */
  const DRAG_TYPE = 'application/x-lightframe-media';

  const ACCEPTED_FORMATS = 'JPEG, PNG, GIF, WebP, AVIF, SVG, MP4, MOV, WebM, PDF';

  let { data }: { data: { siteId: string; siteSlug: string; monoSite: boolean; source: 'r2' | 'supabase'; items: MediaItemRecord[]; folders?: MediaFolderView[]; preferences?: { optimizeImages: boolean } } } = $props();

  /** Préférence du compte : photos converties en AVIF ou WebP et réduites à l'envoi. */
  let optimize = $state(untrack(() => data.preferences?.optimizeImages ?? true));

  async function setOptimize(next: boolean) {
    optimize = next;
    const res = await fetch('/api/preferences', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key: 'optimizeImages', value: next })
    }).catch(() => null);
    if (!res?.ok) ui.error(m.media_optimize_failed());
  }

  /**
   * Explication de l'optimisation : ouverte au survol ou au focus du « i », et gardée ouverte
   * par un clic (seul geste disponible sur un écran tactile) jusqu'au clic suivant ou ailleurs.
   */
  let optimizeHelpOpen = $state(false);
  let optimizeHelpPinned = $state(false);
  let optimizeHelp = $state<HTMLElement>();

  function closeOptimizeHelp() {
    optimizeHelpOpen = false;
    optimizeHelpPinned = false;
  }

  function toggleOptimizeHelp() {
    if (optimizeHelpPinned) {
      closeOptimizeHelp();
      return;
    }
    optimizeHelpOpen = true;
    optimizeHelpPinned = true;
  }

  let siteId = $derived(data.siteId || page.params.siteId || '');
  let isR2 = $derived(data.source === 'r2');
  let viewMode = $state<'grid' | 'list'>('grid');
  // `?q=` : arrivée depuis un autre écran (défaut de vitesse sur une image) avec le fichier déjà cherché.
  let searchQuery = $state(page.url.searchParams.get('q') ?? '');
  let isUploading = $state(false);
  let fileInput: HTMLInputElement;

  interface UploadProgress {
    id: string;
    name: string;
    progress: number;
  }
  let uploads = $state<UploadProgress[]>([]);

  const demoMedia = [
    { id: '1', name: 'hero-bg.jpg', type: 'image', size: '2.4 MB', dimensions: '1920x1080', url: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=400&h=300&fit=crop', uploadedAt: '2 hours ago', filename: '' },
    { id: '2', name: 'logo.png', type: 'image', size: '45 KB', dimensions: '512x512', url: 'https://images.unsplash.com/photo-1599305445671-ac291c95aaa9?w=400&h=300&fit=crop', uploadedAt: '1 day ago', filename: '' },
    { id: '3', name: 'team-photo.jpg', type: 'image', size: '1.8 MB', dimensions: '1600x900', url: 'https://images.unsplash.com/photo-1522071820081-009f0129c71c?w=400&h=300&fit=crop', uploadedAt: '3 days ago', filename: '' },
    { id: '4', name: 'product-1.jpg', type: 'image', size: '890 KB', dimensions: '800x800', url: 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=400&h=300&fit=crop', uploadedAt: '5 days ago', filename: '' },
  ];

  type MediaItem = (typeof demoMedia)[number] & { mime?: string; alt?: string; folderId?: string | null };
  let mediaItems = $state<MediaItem[]>(initialMedia());

  function initialMedia(): MediaItem[] {
    return data.source === 'r2' ? (data.items ?? []).map(mapRecord) : demoMedia;
  }

  function mapRecord(record: MediaItemRecord) {
    return {
      id: record.id,
      name: record.original_name,
      type: record.type?.startsWith('video') ? 'video' : 'image',
      size: fileSize(record.size),
      dimensions: record.dimensions ? `${record.dimensions.width}×${record.dimensions.height}` : '—',
      url: record.url,
      uploadedAt: relativeTime(record.created_at),
      filename: record.filename,
      mime: record.type ?? '',
      alt: record.alt_text ?? '',
      folderId: record.folder_id ?? null,
      // Image sans tailles réduites, ou dont les tailles datent d'une ancienne échelle de largeurs.
      unsized: canResize(record.type ?? '') && record.dimensions?.ladder !== VARIANT_LADDER
    };
  }

  let unsizedCount = $derived(mediaItems.filter((item) => 'unsized' in item && item.unsized).length);
  let sizing = $state<{ done: number; total: number } | null>(null);

  /** Fabrique ici, dans le navigateur, les tailles réduites des images déjà en ligne. */
  async function generateMissingSizes() {
    if (sizing) return;
    const pending = mediaItems.filter((item) => 'unsized' in item && item.unsized);
    sizing = { done: 0, total: pending.length };
    let added = 0;
    let failed = 0;
    for (const item of pending) {
      try {
        const original = await fetch(item.url);
        if (!original.ok) throw new Error(String(original.status));
        const built = await buildVariants(await original.blob(), item.name);
        if (!built) throw new Error('unreadable');
        const body = new FormData();
        appendVariants(body, built);
        const res = await fetch(`/api/sites/${siteId}/media/${item.id}/variants`, { method: 'POST', body });
        if (!res.ok) throw new Error(String(res.status));
        const record = mapRecord((await res.json()) as MediaItemRecord);
        mediaItems = mediaItems.map((entry) => (entry.id === item.id ? record : entry));
        added += 1;
      } catch {
        failed += 1;
      }
      sizing = { done: added + failed, total: pending.length };
    }
    sizing = null;
    if (added > 0) ui.success(m.media_sizes_done({ count: added }));
    if (failed > 0) ui.error(m.media_sizes_failed({ count: failed }));
  }


  // ── Où chaque fichier est utilisé ───────────────────────────────────────────────────────
  type MediaUse = { kind: 'page' | 'post' | 'artwork' | 'product' | 'collection' | 'menu' | 'site'; title: string };
  /** `null` tant que la réponse n'est pas arrivée : rien n'est alors dit de l'usage d'un fichier. */
  let usage = $state<Record<string, MediaUse[]> | null>(null);
  let unusedOnly = $state(false);

  const usesOf = (id: string) => usage?.[id] ?? [];
  let unusedCount = $derived(usage ? mediaItems.filter((item) => usesOf(item.id).length === 0).length : 0);

  function useLabel(use: MediaUse): string {
    if (use.kind === 'site') return m.media_use_site();
    const label = { page: m.media_use_page, post: m.media_use_post, artwork: m.media_use_artwork, product: m.media_use_product, collection: m.media_use_collection, menu: m.media_use_menu }[use.kind];
    return label({ title: use.title });
  }

  const usesList = (id: string) => usesOf(id).map(useLabel).join(', ');

  async function loadUsage() {
    const res = await fetch(`/api/sites/${siteId}/media/usage`).catch(() => null);
    if (!res?.ok) return;
    usage = ((await res.json()) as { usage: Record<string, MediaUse[]> }).usage;
  }

  const SUGGESTABLE = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
  let missingAltOnly = $state(false);
  let suggestingId = $state<string | null>(null);

  let missingAltCount = $derived(
    mediaItems.filter((m) => m.type === 'image' && !m.alt?.trim()).length
  );

  function setAlt(id: string, alt: string) {
    mediaItems = mediaItems.map((m) => (m.id === id ? { ...m, alt } : m));
  }

  async function saveAlt(item: MediaItem, value: string) {
    const alt = value.trim();
    if (alt === (item.alt ?? '')) return;
    const res = await fetch(`/api/sites/${siteId}/media/${item.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ alt_text: alt })
    });
    if (!res.ok) {
      ui.error(m.media_alt_save_failed());
      return;
    }
    setAlt(item.id, alt);
    ui.success(m.media_alt_saved());
  }

  async function suggestAlt(item: MediaItem) {
    suggestingId = item.id;
    try {
      const res = await fetch(`/api/sites/${siteId}/media/${item.id}/alt-suggestion`, { method: 'POST' });
      const body = (await res.json().catch(() => ({}))) as { alt?: string; message?: string };
      if (!res.ok || !body.alt) throw new Error(body.message || m.media_suggestion_unavailable());
      if (item.alt?.trim() && !confirm(m.media_alt_replace_confirm({ alt: body.alt }))) return;
      await saveAlt(item, body.alt);
    } catch (cause) {
      ui.error(cause instanceof Error ? cause.message : m.media_suggestion_unavailable());
    } finally {
      suggestingId = null;
    }
  }

  $effect(() => {
    if (data.source === 'r2') {
      mediaItems = (data.items ?? []).map(mapRecord);
      folders = data.folders ?? [];
    }
  });

  // ── Dossiers ────────────────────────────────────────────────────────────────────────────
  let folders = $state<MediaFolderView[]>(untrack(() => data.folders ?? []));
  /** Dossier ouvert ; `null` : la racine de la médiathèque. */
  let openFolderId = $state<string | null>(null);
  let selection = $state<string[]>([]);
  let moveTarget = $state('');
  let newFolderName = $state<string | null>(null);
  let renaming = $state<{ id: string; name: string } | null>(null);
  let folderBusy = $state(false);
  let dropFolderId = $state<string | null | undefined>(undefined);

  let currentFolderId = $derived(openFolderId && folders.some((folder) => folder.id === openFolderId) ? openFolderId : null);
  let childFolders = $derived(folders.filter((folder) => folder.parentId === currentFolderId));
  /** Du premier niveau au dossier ouvert. */
  let breadcrumb = $derived.by(() => {
    const trail: MediaFolderView[] = [];
    let cursor = currentFolderId;
    while (cursor && trail.length <= folders.length) {
      const folder = folders.find((candidate) => candidate.id === cursor);
      if (!folder) break;
      trail.unshift(folder);
      cursor = folder.parentId;
    }
    return trail;
  });
  let folderIds = $derived(new Set(folders.map((folder) => folder.id)));
  /** Dossier où un fichier s'affiche : un dossier disparu vaut la racine, pour que rien ne se perde de vue. */
  const shownFolderOf = (item: MediaItem) => (item.folderId && folderIds.has(item.folderId) ? item.folderId : null);
  let filesPerFolder = $derived.by(() => {
    const counts = new Map<string, number>();
    for (const item of mediaItems) {
      const folderId = shownFolderOf(item);
      if (folderId) counts.set(folderId, (counts.get(folderId) ?? 0) + 1);
    }
    return counts;
  });
  /** Une recherche ou le filtre des textes manquants portent sur toute la médiathèque. */
  let acrossFolders = $derived(Boolean(searchQuery) || missingAltOnly || unusedOnly);

  function folderPathOf(id: string | null | undefined): string {
    const names: string[] = [];
    let cursor = id ?? null;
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

  // Une recherche ou un filtre change ce qui est affiché : on ne range pas ce qu'on ne voit plus.
  $effect(() => {
    void searchQuery;
    void missingAltOnly;
    void unusedOnly;
    selection = [];
  });

  function openFolder(id: string | null) {
    openFolderId = id;
    selection = [];
    newFolderName = null;
    renaming = null;
  }

  async function folderRequest(path: string, init: RequestInit): Promise<Response | null> {
    if (folderBusy) return null;
    folderBusy = true;
    try {
      const res = await fetch(`/api/sites/${siteId}/media/${path}`, { ...init, headers: { 'content-type': 'application/json' } });
      if (res.ok) return res;
      const body = (await res.json().catch(() => null)) as { message?: string } | null;
      ui.error(body?.message ?? m.media_folder_err_failed());
      return null;
    } catch {
      ui.error(m.media_folder_err_failed());
      return null;
    } finally {
      folderBusy = false;
    }
  }

  async function createFolder(event: SubmitEvent) {
    event.preventDefault();
    if (!newFolderName?.trim()) return;
    const res = await folderRequest('folders', { method: 'POST', body: JSON.stringify({ name: newFolderName, parent_id: currentFolderId }) });
    if (!res) return;
    folders = [...folders, (await res.json()) as MediaFolderView];
    newFolderName = null;
  }

  async function renameFolder(event: SubmitEvent) {
    event.preventDefault();
    const target = renaming;
    if (!target?.name.trim()) return;
    const res = await folderRequest(`folders/${target.id}`, { method: 'PATCH', body: JSON.stringify({ name: target.name }) });
    if (!res) return;
    const renamed = (await res.json()) as MediaFolderView;
    folders = folders.map((folder) => (folder.id === renamed.id ? renamed : folder));
    renaming = null;
  }

  async function removeFolder(folder: MediaFolderView) {
    if (!confirm(m.media_folder_delete_confirm({ name: folder.name }))) return;
    const res = await folderRequest(`folders/${folder.id}`, { method: 'DELETE' });
    if (!res) return;
    // Le dossier part seul : son contenu passe dans le dossier parent.
    mediaItems = mediaItems.map((item) => (item.folderId === folder.id ? { ...item, folderId: folder.parentId } : item));
    folders = folders
      .filter((candidate) => candidate.id !== folder.id)
      .map((candidate) => (candidate.parentId === folder.id ? { ...candidate, parentId: folder.parentId } : candidate));
    ui.success(m.media_folder_deleted());
  }

  async function moveTo(ids: string[], folderId: string | null) {
    const moving = ids.filter((id) => {
      const item = mediaItems.find((candidate) => candidate.id === id);
      return item !== undefined && shownFolderOf(item) !== folderId;
    });
    if (moving.length > 0) {
      const res = await folderRequest('move', { method: 'POST', body: JSON.stringify({ media_ids: moving, folder_id: folderId }) });
      if (!res) return;
      const { moved } = (await res.json()) as { moved: number };
      // Un fichier supprimé entre-temps n'a pas bougé : la page relit la médiathèque.
      if (moved !== moving.length) await invalidateAll();
      else mediaItems = mediaItems.map((item) => (moving.includes(item.id) ? { ...item, folderId } : item));
      ui.success(m.media_moved({ count: moved }));
    }
    // Les fichiers déjà à cet endroit quittent aussi la sélection : ils y sont.
    selection = selection.filter((id) => !ids.includes(id));
  }

  /** Le champ d'un nom de dossier prend le curseur dès qu'il apparaît. */
  const focusNow = (field: HTMLInputElement) => field.focus();

  function toggleSelected(id: string, selected: boolean) {
    selection = selected ? [...selection.filter((other) => other !== id), id] : selection.filter((other) => other !== id);
  }

  /** Une carte glissée emporte toute la sélection si elle en fait partie, sinon elle seule. */
  function startDrag(event: DragEvent, id: string) {
    // Un texte glissé depuis le champ du texte alternatif n'est pas un fichier que l'on range.
    if (!event.dataTransfer || event.target instanceof HTMLInputElement) return;
    event.dataTransfer.setData(DRAG_TYPE, JSON.stringify(selection.includes(id) ? selection : [id]));
    event.dataTransfer.effectAllowed = 'move';
  }

  const carriesMedia = (event: DragEvent) => Boolean(event.dataTransfer?.types.includes(DRAG_TYPE));

  function overFolder(event: DragEvent, folderId: string | null) {
    if (!carriesMedia(event)) return;
    event.preventDefault();
    dropFolderId = folderId;
  }

  function dropOnFolder(event: DragEvent, folderId: string | null) {
    if (!carriesMedia(event)) return;
    event.preventDefault();
    dropFolderId = undefined;
    const raw: unknown = JSON.parse(event.dataTransfer?.getData(DRAG_TYPE) || '[]');
    if (Array.isArray(raw)) void moveTo(raw.filter((id): id is string => typeof id === 'string'), folderId);
  }

  // L'usage se relit au retour sur l'onglet : il a pu changer dans le constructeur entre-temps.
  $effect(() => {
    if (!isR2) return;
    function onVisible() {
      if (document.visibilityState === 'visible') void loadUsage();
    }
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  });

  onMount(async () => {
    if (isR2) void loadUsage();
    if (!isR2 && isSupabaseConfigured && browser) {
      try {
        const items = await getSiteMedia(siteId);
        if (items.length > 0) {
          mediaItems = items.map((item) => ({
            id: item.id,
            name: item.original_name,
            type: item.type,
            size: fileSize(item.size),
            dimensions: item.dimensions ? `${item.dimensions.width}×${item.dimensions.height}` : '—',
            url: item.url,
            uploadedAt: relativeTime(item.created_at),
            filename: item.filename
          }));
        }
      } catch { /* keep demo data */ }
    }
  });

  async function copyUrl(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      ui.success(m.media_url_copied());
    } catch {
      ui.error(m.media_copy_failed());
    }
  }

  let filteredMedia = $derived.by(() => {
    const withoutAlt = missingAltOnly
      ? mediaItems.filter((m) => m.type === 'image' && !m.alt?.trim())
      : mediaItems;
    const all = unusedOnly && usage ? withoutAlt.filter((m) => usesOf(m.id).length === 0) : withoutAlt;
    // Hors recherche, on ne voit que le contenu du dossier ouvert.
    const pool = acrossFolders ? all : all.filter((m) => shownFolderOf(m) === currentFolderId);
    if (!searchQuery) return pool;
    const q = searchQuery.toLowerCase();
    return pool.filter(m => m.name.toLowerCase().includes(q) || m.alt?.toLowerCase().includes(q));
  });

  function trackProgress(id: string): () => void {
    // Smoothly animate a progress bar up to ~90% while the upload runs.
    const timer = setInterval(() => {
      uploads = uploads.map((u) =>
        u.id === id && u.progress < 90 ? { ...u, progress: Math.min(90, u.progress + 12) } : u
      );
    }, 120);
    return () => clearInterval(timer);
  }

  function finishUpload(id: string) {
    uploads = uploads.map((u) => (u.id === id ? { ...u, progress: 100 } : u));
    setTimeout(() => {
      uploads = uploads.filter((u) => u.id !== id);
    }, 500);
  }

  async function handleUpload(files: FileList | null) {
    if (!files || files.length === 0) return;
    isUploading = true;
    let ok = 0;

    for (const file of Array.from(files)) {
      const uid = crypto.randomUUID();
      uploads = [...uploads, { id: uid, name: file.name, progress: 8 }];
      const stop = trackProgress(uid);

      try {
        if (isR2) {
          const fd = new FormData();
          const sent = optimize ? (await optimizeImage(file)).file : file;
          fd.append('file', sent);
          if (currentFolderId) fd.append('folder_id', currentFolderId);
          appendVariants(fd, await buildVariants(sent, sent.name));
          const res = await fetch(`/api/sites/${siteId}/media`, { method: 'POST', body: fd });
          if (!res.ok) {
            const body = (await res.json().catch(() => null)) as { message?: string } | null;
            throw new Error(res.status === 415 ? body?.message : undefined);
          }
          const item = (await res.json()) as MediaItemRecord;
          mediaItems = [mapRecord(item), ...mediaItems];
        } else if (isSupabaseConfigured) {
          const item = await uploadFile(siteId, file);
          mediaItems = [{
            id: item.id,
            name: item.original_name,
            type: item.type,
            size: fileSize(item.size),
            dimensions: item.dimensions ? `${item.dimensions.width}×${item.dimensions.height}` : '—',
            url: item.url,
            uploadedAt: relativeTime(new Date().toISOString()),
            filename: item.filename
          }, ...mediaItems];
        } else {
          // Demo mode: preview the dropped file locally so it appears instantly.
          const url = browser ? URL.createObjectURL(file) : '';
          mediaItems = [{
            id: uid,
            name: file.name,
            type: file.type.startsWith('video') ? 'video' : 'image',
            size: fileSize(file.size),
            dimensions: '—',
            url,
            uploadedAt: relativeTime(new Date().toISOString()),
            filename: file.name
          }, ...mediaItems];
        }
        ok += 1;
      } catch (cause) {
        const reason = cause instanceof Error && cause.message ? ` ${cause.message}` : '';
        ui.error(`${m.media_upload_failed({ name: file.name })}${reason}`);
      } finally {
        stop();
        finishUpload(uid);
      }
    }

    isUploading = false;
    if (ok > 0) ui.success(m.media_uploaded({ count: ok }));
  }

  async function handleDelete(id: string, filename: string) {
    // Un fichier affiché quelque part se supprime en connaissance de cause : l'usage est relu à
    // l'instant, une image a pu être posée sur une page depuis l'ouverture de cet écran.
    if (isR2) await loadUsage();
    const used = usesList(id);
    if (!confirm(used ? m.media_delete_used_confirm({ list: used }) : m.media_delete_confirm())) return;
    if (isR2) {
      try {
        const res = await fetch(`/api/sites/${siteId}/media/${id}`, {
          method: 'DELETE',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ filename })
        });
        if (!res.ok) throw new Error('delete');
      } catch {
        ui.error(m.common_delete_failed());
        return;
      }
    } else if (isSupabaseConfigured) {
      try {
        await deleteMediaApi(id, filename);
      } catch {
        ui.error(m.common_delete_failed());
        return;
      }
    }
    mediaItems = mediaItems.filter(m => m.id !== id);
    selection = selection.filter((other) => other !== id);
    ui.success(m.media_deleted());
  }
</script>

<svelte:window
  onpointerdown={(e) => {
    if (optimizeHelpOpen && e.target instanceof Node && !optimizeHelp?.contains(e.target)) closeOptimizeHelp();
  }}
/>

<svelte:head>
  <title>{m.media_library()} | Lightframe</title>
</svelte:head>

<AppTopbar title={m.media_library()} description={m.media_description()} siteId={siteId} siteSlug={data.siteSlug} monoSite={data.monoSite} />

<div class="media-page">
  <!-- Toolbar -->
  <div class="toolbar">
    <div class="toolbar-left">
      <div class="view-toggle">
        <button
          class="view-btn"
          class:active={viewMode === 'grid'}
          onclick={() => viewMode = 'grid'}
          title={m.table_view_grid()}
          aria-label={m.table_view_grid()}
        >
          <Grid size={18} />
        </button>
        <button
          class="view-btn"
          class:active={viewMode === 'list'}
          onclick={() => viewMode = 'list'}
          title={m.table_view_list()}
          aria-label={m.table_view_list()}
        >
          <List size={18} />
        </button>
      </div>

      <div class="search-box">
        <Search size={16} />
        <input
          type="text"
          placeholder={m.media_search()}
          aria-label={m.media_search()}
          bind:value={searchQuery}
          class="search-input"
        />
      </div>
    </div>

    <div class="toolbar-right">
      {#if isR2 && (missingAltCount > 0 || missingAltOnly)}
        <button
          type="button"
          class="alt-filter"
          class:active={missingAltOnly}
          aria-pressed={missingAltOnly}
          onclick={() => (missingAltOnly = !missingAltOnly)}
        >
          {m.media_missing_alt()} <span class="alt-filter-count">{missingAltCount}</span>
        </button>
      {/if}
      {#if isR2 && usage && (unusedCount > 0 || unusedOnly)}
        <button type="button" class="alt-filter" class:active={unusedOnly} aria-pressed={unusedOnly} onclick={() => (unusedOnly = !unusedOnly)}>
          {m.media_unused_filter()} <span class="alt-filter-count">{unusedCount}</span>
        </button>
      {/if}
      {#if isR2 && (unsizedCount > 0 || sizing)}
        <button type="button" class="alt-filter" title={m.media_sizes_title()} disabled={sizing !== null} onclick={generateMissingSizes}>
          {#if sizing}
            {m.media_sizes_running({ done: sizing.done, total: sizing.total })}
          {:else}
            {m.media_sizes_missing()} <span class="alt-filter-count">{unsizedCount}</span>
          {/if}
        </button>
      {/if}
      <span class="file-count">{m.media_n_files({ count: filteredMedia.length })}</span>
      {#if isR2}
        <label class="optimize-toggle">
          <input type="checkbox" checked={optimize} onchange={(e) => setOptimize(e.currentTarget.checked)} />
          {m.media_optimize()}
        </label>
        <span
          class="optimize-help"
          role="presentation"
          bind:this={optimizeHelp}
          onmouseenter={() => (optimizeHelpOpen = true)}
          onmouseleave={() => {
            if (!optimizeHelpPinned) optimizeHelpOpen = false;
          }}
        >
          <button
            type="button"
            class="optimize-help-btn"
            aria-label={m.media_optimize_help_label()}
            aria-describedby="optimize-help-text"
            onclick={toggleOptimizeHelp}
            onfocus={() => (optimizeHelpOpen = true)}
            onblur={closeOptimizeHelp}
            onkeydown={(e) => {
              if (e.key === 'Escape') closeOptimizeHelp();
            }}
          >
            <Info size={16} />
          </button>
          <span id="optimize-help-text" class="optimize-help-text" role="tooltip" hidden={!optimizeHelpOpen}>
            {m.media_optimize_help()}
          </span>
        </span>
      {/if}
      <input type="file" multiple accept="image/*,video/*,.svg,.pdf" bind:this={fileInput} onchange={(e) => handleUpload(e.currentTarget.files)} hidden />
      <button class="btn btn-primary" onclick={() => fileInput?.click()} disabled={isUploading}>
        <Upload size={18} />
        {isUploading ? m.media_uploading() : m.media_upload()}
      </button>
    </div>
  </div>

  <!-- Drop Zone -->
  <div
    class="drop-zone"
    role="button"
    tabindex="0"
    onclick={() => fileInput?.click()}
    onkeydown={(e) => e.key === 'Enter' && fileInput?.click()}
    ondragover={(e) => { e.preventDefault(); e.currentTarget.classList.add('drag-over'); }}
    ondragleave={(e) => e.currentTarget.classList.remove('drag-over')}
    ondrop={(e) => { e.preventDefault(); e.currentTarget.classList.remove('drag-over'); handleUpload(e.dataTransfer?.files || null); }}
  >
    <Upload size={32} />
    <p><strong>{m.media_drop_strong()}</strong> {m.media_drop_rest()}</p>
    <span>{m.media_formats({ formats: ACCEPTED_FORMATS })}</span>
  </div>

  <!-- Upload progress -->
  {#if uploads.length}
    <div class="uploads-panel">
      {#each uploads as up (up.id)}
        <div class="upload-row">
          <span class="upload-name">{up.name}</span>
          <div class="upload-bar">
            <div class="upload-fill" style:width="{up.progress}%"></div>
          </div>
          <span class="upload-pct">{up.progress}%</span>
        </div>
      {/each}
    </div>
  {/if}

  {#if isR2}
    <!-- Dossiers : fil d'Ariane, sous-dossiers du dossier ouvert, sélection à ranger -->
    <div class="folder-bar">
      <nav aria-label={m.media_folders_label()}>
        <ol class="crumbs">
          <li>
            <button
              type="button"
              class="crumb"
              class:current={currentFolderId === null}
              class:drop-target={dropFolderId === null}
              aria-current={currentFolderId === null ? 'page' : undefined}
              onclick={() => openFolder(null)}
              ondragover={(e) => overFolder(e, null)}
              ondragleave={() => (dropFolderId = undefined)}
              ondrop={(e) => dropOnFolder(e, null)}
            >
              {m.media_library()}
            </button>
          </li>
          {#each breadcrumb as folder (folder.id)}
            <li>
              <ChevronRight size={14} />
              <button
                type="button"
                class="crumb"
                class:current={folder.id === currentFolderId}
                class:drop-target={dropFolderId === folder.id}
                aria-current={folder.id === currentFolderId ? 'page' : undefined}
                onclick={() => openFolder(folder.id)}
                ondragover={(e) => overFolder(e, folder.id)}
                ondragleave={() => (dropFolderId = undefined)}
                ondrop={(e) => dropOnFolder(e, folder.id)}
              >
                {folder.name}
              </button>
            </li>
          {/each}
        </ol>
      </nav>
      {#if newFolderName === null}
        <button type="button" class="btn btn-ghost" onclick={() => { newFolderName = ''; renaming = null; }}>
          <FolderPlus size={18} />
          {m.media_folder_new()}
        </button>
      {:else}
        <form class="folder-form" onsubmit={createFolder}>
          <input
            class="folder-input"
            maxlength={80}
            placeholder={m.media_folder_name()}
            aria-label={m.media_folder_name()}
            bind:value={newFolderName}
            onkeydown={(e) => { if (e.key === 'Escape') newFolderName = null; }}
            {@attach focusNow}
          />
          <button type="submit" class="btn btn-primary" disabled={folderBusy || !newFolderName.trim()}>{m.media_folder_create()}</button>
          <button type="button" class="btn btn-ghost" onclick={() => (newFolderName = null)}>{m.common_cancel()}</button>
        </form>
      {/if}
    </div>

    {#if childFolders.length > 0 && !acrossFolders}
      <ul class="folder-grid">
        {#each childFolders as folder (folder.id)}
          <li
            class="folder-card"
            class:drop-target={dropFolderId === folder.id}
            ondragover={(e) => overFolder(e, folder.id)}
            ondragleave={() => (dropFolderId = undefined)}
            ondrop={(e) => dropOnFolder(e, folder.id)}
          >
            {#if renaming?.id === folder.id}
              <form class="folder-form" onsubmit={renameFolder}>
                <input
                  class="folder-input"
                  maxlength={80}
                  aria-label={m.media_folder_name()}
                  bind:value={renaming.name}
                  onkeydown={(e) => { if (e.key === 'Escape') renaming = null; }}
                  {@attach focusNow}
                />
                <button type="submit" class="action-btn-sm" title={m.common_save()} aria-label={m.common_save()} disabled={folderBusy || !renaming.name.trim()}>
                  <Check size={16} />
                </button>
                <button type="button" class="action-btn-sm" title={m.common_cancel()} aria-label={m.common_cancel()} onclick={() => (renaming = null)}>
                  <X size={16} />
                </button>
              </form>
            {:else}
              <button type="button" class="folder-open" aria-label={m.media_folder_open({ name: folder.name })} onclick={() => openFolder(folder.id)}>
                <Folder size={22} />
                <span class="folder-name">{folder.name}</span>
                <span class="folder-count">{m.media_n_files({ count: filesPerFolder.get(folder.id) ?? 0 })}</span>
              </button>
              <button
                type="button"
                class="action-btn-sm"
                title={m.media_folder_rename({ name: folder.name })}
                aria-label={m.media_folder_rename({ name: folder.name })}
                onclick={() => { renaming = { id: folder.id, name: folder.name }; newFolderName = null; }}
              >
                <Edit size={16} />
              </button>
              <button
                type="button"
                class="action-btn-sm"
                title={m.media_folder_delete({ name: folder.name })}
                aria-label={m.media_folder_delete({ name: folder.name })}
                disabled={folderBusy}
                onclick={() => removeFolder(folder)}
              >
                <Trash2 size={16} />
              </button>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}

    {#if selection.length > 0}
      <form class="selection-bar" onsubmit={(e) => { e.preventDefault(); void moveTo(selection, moveTarget || null); }}>
        <span class="selection-count">{m.media_selected({ count: selection.length })}</span>
        <label class="selection-move">
          {m.media_move_to()}
          <select bind:value={moveTarget}>
            <option value="">{m.media_folder_root()}</option>
            {#each folderChoices as choice (choice.id)}
              <option value={choice.id}>{choice.path}</option>
            {/each}
          </select>
        </label>
        <button type="submit" class="btn btn-primary" disabled={folderBusy}>{m.media_move()}</button>
        <button type="button" class="btn btn-ghost" onclick={() => (selection = [])}>{m.media_selection_clear()}</button>
      </form>
    {/if}
  {/if}

  <!-- Grid View -->
  {#if viewMode === 'grid'}
    <div class="media-grid">
      {#each filteredMedia as item (item.id)}
        <div class="media-card" class:selected={selection.includes(item.id)} role="group" aria-label={item.name} draggable={isR2} ondragstart={(e) => startDrag(e, item.id)}>
          <div class="media-thumb">
            <img src={item.url} alt={item.alt || item.name} loading="lazy" draggable="false" />
            {#if isR2}
              <input
                type="checkbox"
                class="media-select"
                aria-label={m.media_select({ name: item.name })}
                checked={selection.includes(item.id)}
                onchange={(e) => toggleSelected(item.id, e.currentTarget.checked)}
              />
            {/if}
            <div class="media-overlay">
              <button class="overlay-btn" title={m.media_copy_url()} aria-label={m.media_copy_url()} onclick={() => copyUrl(item.url)}>
                <Copy size={16} />
              </button>
              <button class="overlay-btn danger" title={m.common_delete()} aria-label={m.common_delete()} onclick={() => handleDelete(item.id, item.filename)}>
                <Trash2 size={16} />
              </button>
            </div>
          </div>
          <div class="media-info">
            <span class="media-name">{item.name}</span>
            <span class="media-meta">{item.size}{#if item.dimensions !== '—'} &middot; {item.dimensions}{/if}</span>
            {#if usage}
              <span class="media-meta" title={usesList(item.id) || undefined}>
                {usesOf(item.id).length > 0 ? m.media_used_in({ count: usesOf(item.id).length }) : m.media_unused()}
              </span>
            {/if}
            {#if acrossFolders && shownFolderOf(item)}
              <span class="media-meta">{m.media_in_folder({ path: folderPathOf(shownFolderOf(item)) })}</span>
            {/if}
            {#if isR2 && item.type === 'image'}
              <div class="alt-row">
                <input
                  class="alt-input"
                  class:alt-missing={!item.alt?.trim()}
                  value={item.alt}
                  maxlength={300}
                  placeholder={m.media_alt_label()}
                  aria-label={m.media_alt_of({ name: item.name })}
                  onchange={(e) => saveAlt(item, e.currentTarget.value)}
                />
                {#if SUGGESTABLE.includes(item.mime ?? '')}
                  <button
                    type="button"
                    class="alt-ai"
                    onclick={() => suggestAlt(item)}
                    disabled={suggestingId !== null}
                    aria-label={m.media_alt_suggest_for({ name: item.name })}
                    title={m.media_alt_suggest()}
                  >
                    {#if suggestingId === item.id}<Loader2 size={14} class="spin" />{:else}<Sparkles size={14} />{/if}
                  </button>
                {/if}
              </div>
            {/if}
          </div>
        </div>
      {/each}
    </div>

  {:else}
    <!-- List View -->
    <div class="media-list">
      <table class="media-table">
        <thead>
          <tr>
            <th>{m.media_col_file()}</th>
            <th>{m.media_col_size()}</th>
            <th>{m.media_col_dimensions()}</th>
            <th>{m.media_col_added()}</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {#each filteredMedia as item (item.id)}
            <tr>
              <td class="td-file">
                <div class="file-cell">
                  {#if isR2}
                    <input
                      type="checkbox"
                      aria-label={m.media_select({ name: item.name })}
                      checked={selection.includes(item.id)}
                      onchange={(e) => toggleSelected(item.id, e.currentTarget.checked)}
                    />
                  {/if}
                  <img src={item.url} alt={item.alt || item.name} class="file-thumb" loading="lazy" />
                  <span class="file-name">{item.name}</span>
                </div>
              </td>
              <td class="td-meta">{item.size}</td>
              <td class="td-meta">{item.dimensions}</td>
              <td class="td-meta">{item.uploadedAt}</td>
              <td class="td-actions">
                <button class="action-btn-sm" title={m.media_copy_url()} aria-label={m.media_copy_url()} onclick={() => copyUrl(item.url)}>
                  <Copy size={16} />
                </button>
                <button class="action-btn-sm" title={m.common_delete()} aria-label={m.common_delete()} onclick={() => handleDelete(item.id, item.filename)}>
                  <Trash2 size={16} />
                </button>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}

  {#if filteredMedia.length === 0 && (acrossFolders || childFolders.length === 0)}
    <div class="empty-state">
      <Image size={48} />
      <h3>{m.media_empty_title()}</h3>
      <p>{m.media_empty_hint()}</p>
      <button class="btn btn-primary" onclick={() => fileInput?.click()} disabled={isUploading}>
        <Upload size={18} />
        {m.media_upload_files()}
      </button>
    </div>
  {/if}
</div>

<style>
  .media-page {
    padding: 32px 24px;
    /* Pleine largeur, alignée sur la barre du haut ; plafonnée et centrée sur les très grands écrans. */
    width: 100%;
    max-width: 1680px;
    margin: 0 auto;
  }

  /* Dossiers */
  .folder-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 12px;
    margin-bottom: 16px;
  }

  .crumbs {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px;
    margin: 0;
    padding: 0;
    list-style: none;
    color: var(--color-text-muted);
  }

  .crumbs li {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .crumb {
    padding: 6px 10px;
    border: 1px solid transparent;
    border-radius: var(--radius-md);
    background: none;
    color: var(--color-text-secondary);
    font: inherit;
    font-size: 14px;
    cursor: pointer;
  }

  .crumb:hover {
    background: var(--color-bg-secondary);
    color: var(--color-text-primary);
  }

  .crumb.current {
    color: var(--color-text-primary);
    font-weight: 600;
  }

  .folder-form {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: 1;
    min-width: 0;
  }

  .folder-input {
    flex: 1;
    min-width: 0;
    max-width: 280px;
    padding: 8px 12px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-bg-primary);
    color: var(--color-text-primary);
    font: inherit;
    font-size: 14px;
  }

  .folder-input:focus-visible {
    outline: 2px solid var(--color-primary);
    outline-offset: 1px;
  }

  .folder-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
    gap: 12px;
    margin: 0 0 20px;
    padding: 0;
    list-style: none;
  }

  .folder-card {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 6px 8px 6px 6px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    background: var(--color-bg-primary);
    box-shadow: var(--shadow-xs);
  }

  .folder-open {
    display: grid;
    grid-template-columns: auto 1fr;
    align-items: center;
    column-gap: 10px;
    flex: 1;
    min-width: 0;
    padding: 8px;
    border: none;
    border-radius: var(--radius-md);
    background: none;
    color: var(--color-text-primary);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .folder-open :global(svg) {
    grid-row: span 2;
    color: var(--color-text-muted);
  }

  .folder-open:hover {
    background: var(--color-bg-secondary);
  }

  .folder-name {
    overflow: hidden;
    font-size: 14px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .folder-count {
    font-size: 12px;
    color: var(--color-text-muted);
  }

  /* Dossier survolé par des fichiers glissés. */
  .drop-target {
    border-color: var(--color-primary);
    background: var(--color-bg-secondary);
  }

  .selection-bar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 12px;
    margin-bottom: 16px;
    padding: 10px 14px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    background: var(--color-bg-elevated);
    box-shadow: var(--shadow-xs);
    font-size: 14px;
  }

  .selection-count {
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .selection-move {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    color: var(--color-text-secondary);
  }

  .selection-move select {
    max-width: 260px;
    padding: 7px 10px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-bg-primary);
    color: var(--color-text-primary);
    font: inherit;
  }

  .media-select {
    position: absolute;
    top: 10px;
    left: 10px;
    z-index: 2;
    width: 18px;
    height: 18px;
    accent-color: var(--color-primary);
    cursor: pointer;
  }

  .media-card.selected {
    outline: 2px solid var(--color-primary);
    outline-offset: 2px;
  }

  /* Toolbar */
  .toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 20px;
    gap: 16px;
  }

  .toolbar-left,
  .toolbar-right {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  /* Fenêtre étroite : la barre d'outils passe sur plusieurs lignes au lieu de déborder. */
  @media (max-width: 1100px) {
    .toolbar,
    .toolbar-right {
      flex-wrap: wrap;
    }

    .alt-filter,
    .file-count {
      white-space: nowrap;
    }
  }

  .optimize-toggle {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    color: var(--color-text-secondary);
    cursor: pointer;
  }

  .optimize-toggle input {
    accent-color: var(--color-primary);
  }

  .optimize-help {
    position: relative;
    display: inline-flex;
    margin-left: -8px;
  }

  .optimize-help-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: none;
    color: var(--color-text-muted);
    cursor: pointer;
  }

  .optimize-help-btn:hover,
  .optimize-help-btn:focus-visible {
    color: var(--color-text-primary);
    background: var(--color-bg-secondary);
  }

  .optimize-help-text {
    position: absolute;
    top: calc(100% + 8px);
    left: 50%;
    z-index: 20;
    width: 280px;
    max-width: 80vw;
    padding: 12px 14px;
    transform: translateX(-50%);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-bg-elevated);
    box-shadow: var(--shadow-lg);
    font-size: 13px;
    line-height: 1.5;
    color: var(--color-text-secondary);
  }

  .optimize-help-text[hidden] {
    display: none;
  }

  .file-count {
    font-size: 13px;
    color: var(--color-text-muted);
  }

  .view-toggle {
    display: flex;
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    padding: 3px;
    box-shadow: var(--shadow-xs);
  }

  .view-btn {
    width: 34px;
    height: 30px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: transparent;
    border: none;
    border-radius: var(--radius-sm);
    color: var(--color-text-muted);
    cursor: pointer;
    transition: all var(--transition-fast);
  }

  .view-btn.active {
    background: var(--color-primary);
    color: var(--color-on-primary);
  }

  .search-box {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 14px;
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    color: var(--color-text-muted);
    min-width: 200px;
    box-shadow: var(--shadow-xs);
  }

  .search-box:focus-within {
    border-color: var(--color-primary);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary) 10%, transparent);
  }

  .search-input {
    background: none;
    border: none;
    color: var(--color-text-primary);
    font-size: 14px;
    outline: none;
    width: 100%;
  }

  .search-input::placeholder {
    color: var(--color-text-muted);
  }

  /* Drop Zone */
  .drop-zone {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 32px;
    border: 2px dashed var(--color-border);
    border-radius: var(--radius-lg);
    text-align: center;
    color: var(--color-text-muted);
    margin-bottom: 24px;
    transition: all var(--transition-fast);
    cursor: pointer;
  }

  .drop-zone:hover {
    border-color: var(--color-primary);
    background: var(--color-primary-50);
    color: var(--color-primary);
  }

  .drop-zone p {
    margin: 0;
    font-size: 14px;
    color: var(--color-text-secondary);
  }

  .drop-zone span {
    font-size: 12px;
  }

  /* Upload progress */
  .uploads-panel {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin-bottom: 24px;
    padding: 16px 18px;
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-xs);
  }

  .upload-row {
    display: flex;
    align-items: center;
    gap: 14px;
  }

  .upload-name {
    font-size: 13px;
    color: var(--color-text-primary);
    min-width: 140px;
    max-width: 220px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .upload-bar {
    flex: 1;
    height: 6px;
    background: var(--color-bg-tertiary);
    border-radius: var(--radius-full);
    overflow: hidden;
  }

  .upload-fill {
    height: 100%;
    background: var(--color-primary);
    border-radius: var(--radius-full);
    transition: width 150ms ease;
  }

  .upload-pct {
    font-size: 12px;
    font-weight: 600;
    color: var(--color-text-muted);
    width: 38px;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  /* Grid */
  .media-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: 16px;
  }

  .media-card {
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    overflow: hidden;
    transition: all var(--transition-fast);
    box-shadow: var(--shadow-xs);
  }

  .media-card:hover {
    box-shadow: var(--shadow-md);
    border-color: var(--color-border-hover);
  }

  .media-thumb {
    position: relative;
    aspect-ratio: 4/3;
    overflow: hidden;
    background: var(--color-bg-tertiary);
  }

  .media-thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    transition: transform var(--transition-smooth);
  }

  .media-card:hover .media-thumb img {
    transform: scale(1.05);
  }

  .media-overlay {
    position: absolute;
    inset: 0;
    background: rgba(0, 0, 0, 0.4);
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    opacity: 0;
    transition: opacity var(--transition-fast);
  }

  .media-card:hover .media-overlay {
    opacity: 1;
  }

  .overlay-btn {
    width: 36px;
    height: 36px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(255, 255, 255, 0.9);
    border: none;
    border-radius: var(--radius-md);
    color: var(--color-text-primary);
    cursor: pointer;
    transition: all var(--transition-fast);
  }

  .overlay-btn:hover {
    background: white;
    transform: scale(1.1);
  }

  .overlay-btn.danger:hover {
    background: var(--color-error);
    color: white;
  }

  .media-info {
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .media-name {
    font-size: 13px;
    font-weight: 500;
    color: var(--color-text-primary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .media-meta {
    font-size: 12px;
    color: var(--color-text-muted);
  }

  /* List View */
  .media-list {
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    overflow: hidden;
    box-shadow: var(--shadow-xs);
  }

  .media-table {
    width: 100%;
    border-collapse: collapse;
  }

  .media-table thead {
    background: var(--color-bg-secondary);
    border-bottom: 1px solid var(--color-border);
  }

  .media-table th {
    text-align: left;
    padding: 10px 16px;
    font-size: 12px;
    font-weight: 600;
    color: var(--color-text-muted);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .media-table td {
    padding: 12px 16px;
    border-bottom: 1px solid var(--color-border);
  }

  .media-table tr:last-child td {
    border-bottom: none;
  }

  .media-table tr:hover {
    background: var(--color-bg-secondary);
  }

  .file-cell {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .file-thumb {
    width: 40px;
    height: 40px;
    object-fit: cover;
    border-radius: var(--radius-sm);
  }

  .file-name {
    font-size: 14px;
    font-weight: 500;
    color: var(--color-text-primary);
  }

  .td-meta {
    font-size: 13px;
    color: var(--color-text-muted);
  }

  .td-actions {
    display: flex;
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
    transition: all var(--transition-fast);
  }

  .action-btn-sm:hover {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  /* Empty */
  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    padding: 60px 40px;
    color: var(--color-text-muted);
  }

  .empty-state h3 {
    font-size: 16px;
    font-weight: 600;
    color: var(--color-text-primary);
    margin: 16px 0 8px 0;
  }

  .empty-state p {
    font-size: 14px;
    margin: 0 0 24px 0;
  }

  @media (max-width: 768px) {
    .media-page {
      padding: 16px;
    }

    .toolbar,
    .toolbar-left,
    .toolbar-right {
      flex-wrap: wrap;
    }
  }

  .alt-row {
    display: flex;
    gap: 6px;
    margin-top: 8px;
  }

  .alt-input {
    flex: 1;
    min-width: 0;
    padding: 7px 10px;
    border: 1px solid var(--color-border);
    border-radius: 10px;
    background: var(--color-bg-secondary);
    color: var(--color-text-primary);
    font-size: 12.5px;
    transition: all 180ms ease;
  }

  .alt-input.alt-missing {
    border-color: var(--color-warning);
  }

  .alt-input:focus {
    outline: none;
    border-color: var(--color-border-focus);
    box-shadow: 0 0 0 3px var(--color-border-focus);
  }

  .alt-ai {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    flex-shrink: 0;
    border: 1px solid var(--color-border);
    border-radius: 10px;
    background: transparent;
    color: var(--color-primary);
    cursor: pointer;
    transition: all 180ms ease;
  }

  .alt-ai:hover:not(:disabled) {
    background: var(--color-bg-tertiary);
    transform: translateY(-1px);
  }

  .alt-ai:disabled {
    cursor: progress;
    opacity: 0.6;
  }

  .alt-ai:focus-visible,
  .alt-filter:focus-visible {
    outline: 2px solid var(--color-border-focus);
    outline-offset: 2px;
  }

  .alt-filter {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 8px 14px;
    border: 1px solid var(--color-border);
    border-radius: 999px;
    background: transparent;
    color: var(--color-text-secondary);
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    transition: all 180ms ease;
  }

  .alt-filter:hover {
    border-color: var(--color-border-hover);
    color: var(--color-text-primary);
  }

  .alt-filter.active {
    border-color: var(--color-text-primary);
    background: var(--color-text-primary);
    color: var(--color-bg-primary);
  }

  .alt-filter-count {
    font-size: 11px;
    opacity: 0.75;
  }

  :global(.spin) {
    animation: spin 1s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
