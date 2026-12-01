<!--
  LIGHTFRAME — Artworks (Œuvres) list
  The gallery's core content type: artworks attributed to artists.
-->
<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { AppTopbar, DataTable } from '#lib/components/app/index.js';
	import GalleryOverview from '#lib/components/app/extensions/GalleryOverview.svelte';
	import { ui } from '#lib/stores/ui.svelte.js';
	import { Plus, Frame, Edit, Trash2, Brush, PenSquare, Check, X, MoveVertical } from '#lib/components/icons.js';
	import type { Artwork, ArtworkStatus } from '#lib/supabase/index.js';
	import * as artworksApi from '#lib/api/artworks.js';
	import { readDemoArtworks, writeDemoArtworks } from '#lib/utils/demo-artworks.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/i18n.js';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let siteId = $derived(page.params.siteId ?? '');
	let siteSlug = $derived(data.siteSlug || 'my-site');
	let basePath = $derived(data.monoSite ? '/admin' : `/app/sites/${siteId}`);

	let artworks = $state<Artwork[]>([]);
	let activeTab = $state('all');
	let loading = $state(true);

	let publishedCount = $derived(artworks.filter((a) => a.status === 'published').length);
	let draftCount = $derived(artworks.filter((a) => a.status === 'draft').length);
	let soldCount = $derived(artworks.filter((a) => a.status === 'sold').length);

	let view = $state<'table' | 'grid'>('table');
	let artistFilter = $state<string | null>(null);

	let visible = $derived.by(() => {
		let rows = artworks;
		if (activeTab !== 'all') rows = rows.filter((a) => a.status === activeTab);
		if (artistFilter) rows = rows.filter((a) => a.artist === artistFilter);
		return rows;
	});

	let artists = $derived.by(() => {
		const map = new Map<string, number>();
		for (const a of artworks) {
			const name = a.artist?.trim();
			if (!name) continue;
			map.set(name, (map.get(name) ?? 0) + 1);
		}
		return [...map.entries()].map(([name, count]) => ({ name, count })).sort((x, y) => y.count - x.count);
	});

	const columns = [
		{ key: 'title', label: m.art_col_artwork(), sortable: true, accessor: (a: Artwork) => a.title },
		{ key: 'artist', label: m.art_col_artist(), sortable: true, width: '180px', accessor: (a: Artwork) => a.artist },
		{ key: 'year', label: m.art_col_year(), sortable: true, width: '90px', accessor: (a: Artwork) => a.year ?? '' },
		{ key: 'medium', label: m.art_col_medium(), width: '170px' },
		{ key: 'price', label: m.art_col_price(), sortable: true, width: '120px', align: 'right' as const, accessor: (a: Artwork) => a.price ?? 0 },
		{ key: 'status', label: m.common_status(), width: '130px' },
		{ key: 'actions', label: '', width: '130px', align: 'right' as const }
	];

	/** Vrai quand le serveur a une base : les écritures passent alors par l'API. */
	let persisted = $derived(data.source === 'db');

	$effect(() => {
		if (data.source === 'db' && Array.isArray(data.artworks)) {
			artworks = data.artworks.map((a) => ({ ...a }));
			loading = false;
			return;
		}
		const id = siteId;
		if (!id) return;

		loading = true;
		artworks = readDemoArtworks(id);
		loading = false;
	});

	function formatPrice(a: Artwork): string {
		if (a.price == null) return '—';
		try {
			return new Intl.NumberFormat(locale, {
				style: 'currency',
				currency: a.currency || 'EUR',
				maximumFractionDigits: 0
			}).format(a.price);
		} catch {
			return `${a.price}`;
		}
	}

	const locale = getLocale();

	const statusLabels: Record<Artwork['status'], () => string> = {
		published: m.art_status_published,
		draft: m.common_draft,
		sold: m.art_status_sold
	};

	function newArtwork() {
		void goto(`${basePath}/artworks/new`);
	}

	/** Retire de la liste les seules œuvres réellement supprimées et renvoie leur nombre. */
	async function removeArtworks(ids: string[]): Promise<number> {
		if (!persisted) {
			const next = artworks.filter((a) => !ids.includes(a.id));
			artworks = next;
			writeDemoArtworks(siteId, next);
			return ids.length;
		}
		const results = await Promise.allSettled(ids.map((id) => artworksApi.deleteArtwork(siteId, id)));
		const deleted = ids.filter((_, i) => results[i].status === 'fulfilled');
		artworks = artworks.filter((a) => !deleted.includes(a.id));
		const failure = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
		if (failure) {
			ui.error(failure.reason instanceof Error ? failure.reason.message : m.art_delete_failed());
		}
		return deleted.length;
	}

	async function handleDelete(a: Artwork) {
		if (!confirm(m.common_delete_confirm({ title: a.title || m.common_untitled() }))) return;
		if (await removeArtworks([a.id])) ui.success(m.art_deleted_one());
	}

	async function handleBulkDelete(ids: string[], clear: () => void) {
		if (!confirm(m.art_bulk_delete_confirm({ count: ids.length }))) return;
		const deleted = await removeArtworks(ids);
		clear();
		if (deleted) ui.success(m.art_deleted({ count: deleted }));
	}

	// --- Quick edit (inline) ---
	let quickEditId = $state<string | null>(null);
	let qe = $state<{ title: string; artist: string; status: ArtworkStatus }>({
		title: '',
		artist: '',
		status: 'draft'
	});

	function startQuickEdit(a: Artwork) {
		quickEditId = a.id;
		qe = { title: a.title, artist: a.artist, status: a.status };
	}
	function cancelQuickEdit() {
		quickEditId = null;
	}
	async function saveQuickEdit(a: Artwork) {
		const patch = { title: qe.title.trim() || a.title, artist: qe.artist.trim(), status: qe.status };
		try {
			if (persisted) await artworksApi.updateArtwork(siteId, a.id, patch);
			artworks = artworks.map((x) => (x.id === a.id ? { ...x, ...patch, updated_at: new Date().toISOString() } : x));
			if (!persisted) writeDemoArtworks(siteId, artworks);
			quickEditId = null;
			ui.success(m.art_updated());
		} catch (err) {
			ui.error(err instanceof Error ? err.message : m.common_update_failed());
		}
	}

	// --- Drag to reorder ---
	let reordering = $state(false);
	let dragIndex = $state<number | null>(null);
	let overIndex = $state<number | null>(null);

	function onDragStart(i: number) {
		dragIndex = i;
	}
	function onDragOver(e: DragEvent, i: number) {
		e.preventDefault();
		overIndex = i;
	}
	function onDragEnd() {
		dragIndex = null;
		overIndex = null;
	}
	async function onDrop(target: number) {
		if (dragIndex === null || dragIndex === target) {
			onDragEnd();
			return;
		}
		const previous = artworks;
		const next = [...artworks];
		const [moved] = next.splice(dragIndex, 1);
		next.splice(target, 0, moved);
		artworks = next.map((a, i) => ({ ...a, sort_order: i }));
		onDragEnd();
		try {
			if (persisted) {
				await artworksApi.reorderArtworks(siteId, artworks.map((a) => a.id));
			} else {
				writeDemoArtworks(siteId, artworks);
			}
		} catch (err) {
			artworks = previous;
			ui.error(err instanceof Error ? err.message : m.art_reorder_failed());
		}
	}
</script>

<svelte:head>
	<title>{m.ext_gallery_nav()} — Lightframe</title>
</svelte:head>

<AppTopbar
	title={m.ext_gallery_nav()}
	description={m.art_description()}
	siteId={siteId}
	siteSlug={siteSlug}
	monoSite={data.monoSite}
/>

<div class="artworks-manager">
	{#if !loading && !reordering}
		<GalleryOverview {artworks} />
	{/if}

	{#if artists.length}
		<div class="artists-bar">
			<span class="artists-label"><Brush size={15} /> {m.art_artists()}</span>
			<div class="artist-chips">
				<button
					type="button"
					class="artist-chip"
					class:active={artistFilter === null}
					onclick={() => (artistFilter = null)}
				>
					{m.art_all_artists()} <span class="chip-count">{artworks.length}</span>
				</button>
				{#each artists as a (a.name)}
					<button
						type="button"
						class="artist-chip"
						class:active={artistFilter === a.name}
						onclick={() => (artistFilter = artistFilter === a.name ? null : a.name)}
					>
						{a.name} <span class="chip-count">{a.count}</span>
					</button>
				{/each}
			</div>
		</div>
	{/if}

	{#if reordering}
		<div class="reorder-head">
			<div class="reorder-info">
				<MoveVertical size={16} />
				<span>{m.art_reorder_hint()}</span>
			</div>
			<button type="button" class="btn btn-primary" onclick={() => (reordering = false)}>
				<Check size={16} />
				{m.art_done()}
			</button>
		</div>
		<div class="reorder-grid">
			{#each artworks as a, i (a.id)}
				<div
					class="reorder-tile"
					class:dragging={dragIndex === i}
					class:over={overIndex === i && dragIndex !== i}
					draggable="true"
					role="button"
					tabindex="0"
					ondragstart={() => onDragStart(i)}
					ondragover={(e) => onDragOver(e, i)}
					ondrop={() => onDrop(i)}
					ondragend={onDragEnd}
				>
					<span class="reorder-grip"><MoveVertical size={16} /></span>
					<span class="reorder-thumb" class:empty={!a.featured_image}>
						{#if a.featured_image}
							<img src={a.featured_image} alt={a.title} />
						{:else}
							<Frame size={16} />
						{/if}
					</span>
					<span class="reorder-text">
						<span class="reorder-title">{a.title || m.common_untitled()}</span>
						<span class="reorder-artist">{a.artist || '—'}</span>
					</span>
					<span class="reorder-index">{i + 1}</span>
				</div>
			{/each}
		</div>
	{:else}
	<DataTable
		rows={visible}
		{columns}
		{loading}
		getId={(a) => a.id}
		searchValue={(a) => `${a.title} ${a.artist} ${a.medium ?? ''} ${a.year ?? ''}`}
		searchPlaceholder={m.art_search()}
		selectable
		bind:view
		pageSize={12}
		tabs={[
			{ id: 'all', label: m.art_tab_all(), count: artworks.length },
			{ id: 'published', label: m.art_status_published(), count: publishedCount },
			{ id: 'draft', label: m.common_drafts(), count: draftCount },
			{ id: 'sold', label: m.art_tab_sold(), count: soldCount }
		]}
		bind:activeTab
		emptyTitle={m.art_empty_title()}
		emptyHint={m.art_empty_hint()}
	>
		{#snippet toolbarEnd()}
			<button type="button" class="btn btn-ghost" onclick={() => (reordering = true)}>
				<MoveVertical size={16} />
				{m.art_reorder()}
			</button>
			<button type="button" class="btn btn-primary" onclick={newArtwork}>
				<Plus size={18} />
				{m.ext_gallery_new()}
			</button>
		{/snippet}

		{#snippet bulkActions(ids, clear)}
			<button type="button" class="bulk-btn danger" onclick={() => handleBulkDelete(ids, clear)}>
				<Trash2 size={14} />
				{m.common_delete()}
			</button>
		{/snippet}

		{#snippet cell(a, col)}
			{#if col.key === 'title'}
				{#if quickEditId === a.id}
					<input class="qe-input" bind:value={qe.title} placeholder={m.common_title()} aria-label={m.common_title()} />
				{:else}
					<a href="{basePath}/artworks/{a.id}" class="art-link">
						<span class="thumb" class:empty={!a.featured_image}>
							{#if a.featured_image}
								<img src={a.featured_image} alt={a.title} />
							{:else}
								<Frame size={18} />
							{/if}
						</span>
						<span class="art-title">{a.title || m.common_untitled()}</span>
					</a>
				{/if}
			{:else if col.key === 'artist'}
				{#if quickEditId === a.id}
					<input class="qe-input" bind:value={qe.artist} placeholder={m.art_col_artist()} aria-label={m.art_col_artist()} />
				{:else}
					<span class="artist"><Brush size={14} /> {a.artist || '—'}</span>
				{/if}
			{:else if col.key === 'year'}
				<span class="muted">{a.year || '—'}</span>
			{:else if col.key === 'medium'}
				<span class="muted">{a.medium || '—'}</span>
			{:else if col.key === 'price'}
				<span class="price">{formatPrice(a)}</span>
			{:else if col.key === 'status'}
				{#if quickEditId === a.id}
					<select class="qe-input" bind:value={qe.status} aria-label={m.common_status()}>
						<option value="draft">{m.common_draft()}</option>
						<option value="published">{m.art_status_published()}</option>
						<option value="sold">{m.art_status_sold()}</option>
					</select>
				{:else}
					<span class="status-badge status-{a.status}">{statusLabels[a.status]()}</span>
				{/if}
			{:else if col.key === 'actions'}
				{#if quickEditId === a.id}
					<div class="actions-cell">
						<button type="button" class="action-btn-sm save" title={m.common_save()} onclick={() => saveQuickEdit(a)}>
							<Check size={16} />
						</button>
						<button type="button" class="action-btn-sm" title={m.common_cancel()} onclick={cancelQuickEdit}>
							<X size={16} />
						</button>
					</div>
				{:else}
					<div class="actions-cell">
						<button type="button" class="action-btn-sm" title={m.common_quick_edit()} onclick={() => startQuickEdit(a)}>
							<PenSquare size={16} />
						</button>
						<a href="{basePath}/artworks/{a.id}" class="action-btn-sm" title={m.common_edit()}>
							<Edit size={16} />
						</a>
						<button type="button" class="action-btn-sm danger-hover" title={m.common_delete()} onclick={() => handleDelete(a)}>
							<Trash2 size={16} />
						</button>
					</div>
				{/if}
			{/if}
		{/snippet}

		{#snippet card(a)}
			<a href="{basePath}/artworks/{a.id}" class="art-card">
				<span class="art-card-img" class:empty={!a.featured_image}>
					{#if a.featured_image}
						<img src={a.featured_image} alt={a.title} />
					{:else}
						<Frame size={28} />
					{/if}
					<span class="art-card-status status-{a.status}">{statusLabels[a.status]()}</span>
				</span>
				<span class="art-card-body">
					<span class="art-card-title">{a.title || m.common_untitled()}</span>
					<span class="art-card-artist">{a.artist || '—'}</span>
					<span class="art-card-meta">
						<span>{a.year || '—'}</span>
						<span class="art-card-price">{formatPrice(a)}</span>
					</span>
				</span>
			</a>
		{/snippet}
	</DataTable>
	{/if}
</div>

<style>
	.artworks-manager {
		padding: 32px 24px;
		/* Pleine largeur, alignée sur la barre du haut ; plafonnée et centrée sur les très grands écrans. */
		width: 100%;
		max-width: 1680px;
		margin: 0 auto;
	}

	.artists-bar {
		display: flex;
		align-items: flex-start;
		gap: 14px;
		margin-bottom: 20px;
		padding: 14px 16px;
		background: var(--color-bg-primary);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow-xs);
		flex-wrap: wrap;
	}

	.artists-label {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 13px;
		font-weight: 600;
		color: var(--color-text-secondary);
		padding-top: 5px;
		white-space: nowrap;
	}

	.artist-chips {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		flex: 1;
	}

	.artist-chip {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 6px 12px;
		border-radius: var(--radius-full);
		border: 1px solid var(--color-border);
		background: var(--color-bg-secondary);
		color: var(--color-text-secondary);
		font-size: 13px;
		font-weight: 500;
		cursor: pointer;
		transition: all var(--transition-fast);
	}

	.artist-chip:hover {
		border-color: var(--color-border-hover);
		color: var(--color-text-primary);
	}

	.artist-chip.active {
		background: var(--color-primary);
		color: var(--color-on-primary);
		border-color: var(--color-primary);
	}

	.chip-count {
		font-size: 11px;
		opacity: 0.7;
	}

	.art-card {
		display: flex;
		flex-direction: column;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		overflow: hidden;
		background: var(--color-bg-primary);
		text-decoration: none;
		transition: all var(--transition-fast);
		box-shadow: var(--shadow-xs);
	}

	.art-card:hover {
		box-shadow: var(--shadow-md);
		border-color: var(--color-border-hover);
		transform: translateY(-2px);
	}

	.art-card-img {
		position: relative;
		aspect-ratio: 1 / 1;
		display: flex;
		align-items: center;
		justify-content: center;
		background: var(--color-bg-tertiary);
		color: var(--color-text-muted);
	}

	.art-card-img img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.art-card-status {
		position: absolute;
		top: 8px;
		right: 8px;
		padding: 3px 9px;
		font-size: 11px;
		font-weight: 600;
		border-radius: var(--radius-full);
		backdrop-filter: blur(4px);
	}

	.art-card-body {
		display: flex;
		flex-direction: column;
		gap: 3px;
		padding: 12px 14px 14px;
	}

	.art-card-title {
		font-size: 14px;
		font-weight: 600;
		color: var(--color-text-primary);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.art-card-artist {
		font-size: 13px;
		color: var(--color-text-secondary);
	}

	.art-card-meta {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-top: 6px;
		font-size: 12px;
		color: var(--color-text-muted);
	}

	.art-card-price {
		font-weight: 600;
		color: var(--color-text-primary);
		font-variant-numeric: tabular-nums;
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

	.btn-ghost {
		background: transparent;
		color: var(--color-text-secondary);
		border: 1px solid var(--color-border);
	}

	.btn-ghost:hover {
		background: var(--color-bg-tertiary);
		color: var(--color-text-primary);
	}

	.reorder-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		padding: 14px 16px;
		margin-bottom: 16px;
		background: var(--color-primary-50);
		border: 1px solid color-mix(in srgb, var(--color-primary) 22%, transparent);
		border-radius: var(--radius-lg);
		flex-wrap: wrap;
	}

	.reorder-info {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		font-size: 13.5px;
		font-weight: 500;
		color: var(--color-primary);
	}

	.reorder-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
		gap: 12px;
	}

	.reorder-tile {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 10px 12px;
		background: var(--color-bg-primary);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		box-shadow: var(--shadow-xs);
		cursor: grab;
		transition: border-color var(--transition-fast), opacity var(--transition-fast);
	}

	.reorder-tile.dragging {
		opacity: 0.4;
		cursor: grabbing;
	}

	.reorder-tile.over {
		border-color: var(--color-primary);
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary) 12%, transparent);
	}

	.reorder-grip {
		color: var(--color-text-muted);
		flex-shrink: 0;
	}

	.reorder-thumb {
		width: 40px;
		height: 40px;
		flex-shrink: 0;
		border-radius: var(--radius-sm);
		overflow: hidden;
		display: flex;
		align-items: center;
		justify-content: center;
		background: var(--color-bg-tertiary);
		color: var(--color-text-muted);
	}

	.reorder-thumb img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.reorder-text {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	.reorder-title {
		font-size: 14px;
		font-weight: 500;
		color: var(--color-text-primary);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.reorder-artist {
		font-size: 12px;
		color: var(--color-text-muted);
	}

	.reorder-index {
		font-size: 12px;
		font-weight: 600;
		color: var(--color-text-muted);
		font-variant-numeric: tabular-nums;
		flex-shrink: 0;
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

	.art-link {
		display: flex;
		align-items: center;
		gap: 12px;
		text-decoration: none;
	}

	.thumb {
		width: 40px;
		height: 40px;
		flex-shrink: 0;
		border-radius: var(--radius-md);
		overflow: hidden;
		display: flex;
		align-items: center;
		justify-content: center;
		background: var(--color-bg-tertiary);
		color: var(--color-text-muted);
	}

	.thumb img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.art-title {
		font-weight: 500;
		color: var(--color-text-primary);
	}

	.art-link:hover .art-title {
		color: var(--color-primary);
	}

	.artist {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 13px;
		color: var(--color-text-secondary);
	}

	.muted {
		color: var(--color-text-muted);
		font-size: 13px;
	}

	.price {
		font-variant-numeric: tabular-nums;
		font-weight: 600;
		color: var(--color-text-primary);
		font-size: 13.5px;
	}

	.status-badge {
		display: inline-flex;
		align-items: center;
		padding: 4px 10px;
		font-size: 12px;
		font-weight: 500;
		border-radius: var(--radius-full);
	}

	.status-published {
		background: var(--color-success-bg);
		color: var(--color-success);
	}

	.status-draft {
		background: var(--color-bg-tertiary);
		color: var(--color-text-muted);
	}

	.status-sold {
		background: var(--color-warning-bg);
		color: var(--color-warning);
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
