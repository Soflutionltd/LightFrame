<!--
  LIGHTFRAME — Blog posts list (DataTable-powered)
-->
<script lang="ts">
	import { page } from '$app/state';
	import { browser } from '$app/env';
	import { goto } from '$app/navigation';
	import { AppTopbar, DataTable } from '#lib/components/app/index.js';
	import { ui } from '#lib/stores/ui.svelte.js';
	import { Plus, FileText, Edit, Trash2, Clock, Check, PenSquare, X } from '#lib/components/icons.js';
	import {
		getSitePosts,
		createPost,
		deletePost,
		updatePost,
		isSupabaseConfigured,
		type Post
	} from '#lib/supabase/index.js';
	import { getLocale } from '#lib/i18n.js';
	import { isScheduled } from '#lib/utils/publish-date.js';
	import { m } from '#lib/paraglide/messages.js';

	let { data } = $props();
	let siteId = $derived(page.params.siteId ?? '');
	let useServerApi = $derived(Boolean(data.writable));

	const DEMO_STORAGE_KEY = (id: string) => `lightframe_demo_posts_${id}`;

	function defaultDemoPosts(sid: string): Post[] {
		const now = new Date().toISOString();
		return [
			{
				id: 'demo-post-1',
				site_id: sid,
				title: 'Bienvenue sur le blog',
				slug: 'bienvenue-sur-le-blog',
				content: '# Hello\n\nContenu de démo.',
				excerpt: 'Article de démonstration',
				featured_image: '',
				category: 'Annonce',
				tags: ['demo', 'news'],
				status: 'published',
				published_at: now,
				created_at: now,
				updated_at: now
			},
			{
				id: 'demo-post-2',
				site_id: sid,
				title: 'Brouillon en cours',
				slug: 'brouillon-en-cours',
				content: '',
				category: 'Guide',
				tags: [],
				status: 'draft',
				created_at: now,
				updated_at: now
			}
		];
	}

	function readDemoPosts(sid: string): Post[] {
		if (!browser) return [];
		try {
			const raw = sessionStorage.getItem(DEMO_STORAGE_KEY(sid));
			if (raw) return JSON.parse(raw) as Post[];
		} catch {
			/* ignore */
		}
		const initial = defaultDemoPosts(sid);
		sessionStorage.setItem(DEMO_STORAGE_KEY(sid), JSON.stringify(initial));
		return initial;
	}

	function writeDemoPosts(sid: string, list: Post[]) {
		if (!browser) return;
		sessionStorage.setItem(DEMO_STORAGE_KEY(sid), JSON.stringify(list));
	}

	let posts = $state<Post[]>([]);
	let activeTab = $state('all');
	let loading = $state(true);

	let publishedCount = $derived(posts.filter((p) => p.status === 'published').length);
	let draftCount = $derived(posts.filter((p) => p.status === 'draft').length);

	let visiblePosts = $derived.by(() => {
		if (activeTab === 'published') return posts.filter((p) => p.status === 'published');
		if (activeTab === 'draft') return posts.filter((p) => p.status === 'draft');
		return posts;
	});

	const columns = [
		{ key: 'title', label: m.common_title(), sortable: true, accessor: (p: Post) => p.title },
		{ key: 'status', label: m.common_status(), width: '130px' },
		{ key: 'category', label: m.common_category(), width: '160px' },
		{
			key: 'date',
			label: m.common_date(),
			sortable: true,
			width: '160px',
			accessor: (p: Post) => p.published_at ?? p.updated_at ?? p.created_at ?? ''
		},
		{ key: 'actions', label: '', width: '120px', align: 'right' as const }
	];

	$effect(() => {
		const id = siteId;
		if (!id) return;

		if (data.writable) {
			posts = (data.posts ?? []) as Post[];
			loading = false;
			return;
		}

		if (!isSupabaseConfigured) {
			loading = true;
			posts = readDemoPosts(id);
			loading = false;
			return;
		}

		loading = true;
		void getSitePosts(id)
			.then((rows) => {
				posts = rows;
			})
			.finally(() => {
				loading = false;
			});
	});

	function formatDate(iso: string | undefined) {
		if (!iso) return '—';
		try {
			return new Date(iso).toLocaleDateString(getLocale(), {
				day: 'numeric',
				month: 'short',
				year: 'numeric'
			});
		} catch {
			return '—';
		}
	}

	async function handleNewPost() {
		if (useServerApi) {
			try {
				const res = await fetch(`/api/sites/${siteId}/posts`, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						title: m.common_untitled(),
						slug: `untitled-${Date.now()}`,
						status: 'draft'
					})
				});
				if (!res.ok) throw new Error();
				const created = (await res.json()) as Post;
				await goto(`/app/sites/${siteId}/blog/${created.id}`);
			} catch {
				ui.error(m.blog_create_failed());
			}
			return;
		}

		if (!isSupabaseConfigured) {
			const now = new Date().toISOString();
			const newPost: Post = {
				id: crypto.randomUUID(),
				site_id: siteId,
				title: m.common_untitled(),
				slug: `untitled-${Date.now()}`,
				content: '',
				excerpt: '',
				featured_image: '',
				category: '',
				tags: [],
				status: 'draft',
				created_at: now,
				updated_at: now
			};
			const next = [newPost, ...posts];
			posts = next;
			writeDemoPosts(siteId, next);
			await goto(`/app/sites/${siteId}/blog/${newPost.id}`);
			return;
		}

		try {
			const created = await createPost({
				site_id: siteId,
				title: m.common_untitled(),
				slug: `untitled-${Date.now()}`,
				status: 'draft'
			});
			await goto(`/app/sites/${siteId}/blog/${created.id}`);
		} catch {
			ui.error(m.blog_create_failed());
		}
	}

	/** Retire de la liste les seuls articles réellement supprimés et renvoie leur nombre. */
	async function removePosts(ids: string[]): Promise<number> {
		let deleted: string[];
		if (useServerApi) {
			const results = await Promise.all(
				ids.map((id) =>
					fetch(`/api/sites/${siteId}/posts/${id}`, { method: 'DELETE' })
						.then((res) => res.ok)
						.catch(() => false)
				)
			);
			deleted = ids.filter((_, i) => results[i]);
		} else if (!isSupabaseConfigured) {
			deleted = ids;
		} else {
			const results = await Promise.all(
				ids.map((id) =>
					deletePost(id)
						.then(() => true)
						.catch(() => false)
				)
			);
			deleted = ids.filter((_, i) => results[i]);
		}

		const next = posts.filter((p) => !deleted.includes(p.id));
		posts = next;
		if (!useServerApi && !isSupabaseConfigured) writeDemoPosts(siteId, next);
		if (deleted.length < ids.length) ui.error(m.blog_delete_failed());
		return deleted.length;
	}

	async function handleDelete(post: Post) {
		if (!confirm(m.common_delete_confirm({ title: post.title }))) return;
		if (await removePosts([post.id])) ui.success(m.blog_deleted({ count: 1 }));
	}

	async function handleBulkDelete(ids: string[], clear: () => void) {
		if (!confirm(m.blog_bulk_delete_confirm({ count: ids.length }))) return;
		const deleted = await removePosts(ids);
		clear();
		if (deleted) ui.success(m.blog_deleted({ count: deleted }));
	}

	// --- Quick edit (inline) ---
	let quickEditId = $state<string | null>(null);
	let qe = $state<{ title: string; category: string; status: 'draft' | 'published' }>({
		title: '',
		category: '',
		status: 'draft'
	});

	function startQuickEdit(p: Post) {
		quickEditId = p.id;
		qe = { title: p.title, category: p.category ?? '', status: p.status };
	}
	function cancelQuickEdit() {
		quickEditId = null;
	}
	async function saveQuickEdit(p: Post) {
		const patch = { title: qe.title.trim() || p.title, category: qe.category.trim(), status: qe.status };
		try {
			if (useServerApi) {
				const res = await fetch(`/api/sites/${siteId}/posts/${p.id}`, {
					method: 'PUT',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify(patch)
				});
				if (!res.ok) throw new Error();
			} else if (isSupabaseConfigured) {
				await updatePost(p.id, patch);
			}
			posts = posts.map((x) => (x.id === p.id ? { ...x, ...patch, updated_at: new Date().toISOString() } : x));
			if (!useServerApi && !isSupabaseConfigured) writeDemoPosts(siteId, posts);
			quickEditId = null;
			ui.success(m.blog_updated());
		} catch {
			ui.error(m.common_update_failed());
		}
	}
</script>

<svelte:head>
	<title>{m.nav_posts()} | Lightframe</title>
</svelte:head>

<AppTopbar title={m.nav_posts()} description={m.blog_description()} siteId={siteId} siteSlug={data.siteSlug} monoSite={data.monoSite} />

<div class="blog-manager">
	<DataTable
		rows={visiblePosts}
		{columns}
		{loading}
		getId={(p) => p.id}
		searchValue={(p) => `${p.title} ${p.slug} ${p.category ?? ''}`}
		searchPlaceholder={m.blog_search()}
		selectable
		tabs={[
			{ id: 'all', label: m.blog_tab_all(), count: posts.length },
			{ id: 'published', label: m.blog_tab_published(), count: publishedCount },
			{ id: 'draft', label: m.common_drafts(), count: draftCount }
		]}
		bind:activeTab
		emptyTitle={m.blog_empty_title()}
		emptyHint={m.blog_empty_hint()}
	>
		{#snippet toolbarEnd()}
			<button type="button" class="btn btn-primary" onclick={handleNewPost}>
				<Plus size={18} />
				{m.blog_new()}
			</button>
		{/snippet}

		{#snippet bulkActions(ids, clear)}
			<button type="button" class="bulk-btn danger" onclick={() => handleBulkDelete(ids, clear)}>
				<Trash2 size={14} />
				{m.common_delete()}
			</button>
		{/snippet}

		{#snippet cell(post, col)}
			{#if col.key === 'title'}
				{#if quickEditId === post.id}
					<input class="qe-input" bind:value={qe.title} placeholder={m.common_title()} aria-label={m.common_title()} />
				{:else}
					<a href="/app/sites/{siteId}/blog/{post.id}" class="post-link">
						<FileText size={18} />
						<span class="post-title">{post.title}</span>
					</a>
				{/if}
			{:else if col.key === 'status'}
				{#if quickEditId === post.id}
					<select class="qe-input" bind:value={qe.status} aria-label={m.common_status()}>
						<option value="draft">{m.common_draft()}</option>
						<option value="published">{m.blog_status_published()}</option>
					</select>
				{:else}
					<span
						class="status-badge"
						class:published={post.status === 'published'}
						class:draft={post.status === 'draft'}
					>
						{#if post.status === 'published'}<Check size={12} />{/if}
						{post.status === 'published' ? m.blog_status_published() : m.common_draft()}
					</span>
					{#if post.status === 'published' && post.draft}
						<span class="status-badge scheduled">{m.blog_status_changes()}</span>
					{/if}
					{#if post.status === 'published' && isScheduled(post.published_at)}
						<span class="status-badge scheduled">
							<Clock size={12} />
							{m.blog_status_scheduled()}
						</span>
					{/if}
				{/if}
			{:else if col.key === 'category'}
				{#if quickEditId === post.id}
					<input class="qe-input" bind:value={qe.category} placeholder={m.common_category()} aria-label={m.common_category()} />
				{:else}
					<span class="category">{post.category?.trim() ? post.category : '—'}</span>
				{/if}
			{:else if col.key === 'date'}
				<span class="date">
					<Clock size={14} />
					{formatDate(post.status === 'published' ? post.published_at : post.updated_at)}
				</span>
			{:else if col.key === 'actions'}
				{#if quickEditId === post.id}
					<div class="actions-cell">
						<button type="button" class="action-btn-sm save" title={m.common_save()} onclick={() => saveQuickEdit(post)}>
							<Check size={16} />
						</button>
						<button type="button" class="action-btn-sm" title={m.common_cancel()} onclick={cancelQuickEdit}>
							<X size={16} />
						</button>
					</div>
				{:else}
					<div class="actions-cell">
						<button type="button" class="action-btn-sm" title={m.common_quick_edit()} onclick={() => startQuickEdit(post)}>
							<PenSquare size={16} />
						</button>
						<a href="/app/sites/{siteId}/blog/{post.id}" class="action-btn-sm" title={m.common_edit()}>
							<Edit size={16} />
						</a>
						<button
							type="button"
							class="action-btn-sm danger-hover"
							title={m.common_delete()}
							onclick={() => handleDelete(post)}
						>
							<Trash2 size={16} />
						</button>
					</div>
				{/if}
			{/if}
		{/snippet}
	</DataTable>
</div>

<style>
	.blog-manager {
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

	.post-link {
		display: flex;
		align-items: center;
		gap: 10px;
		text-decoration: none;
		color: var(--color-text-muted);
	}

	.post-title {
		font-weight: 500;
		color: var(--color-text-primary);
	}

	.post-link:hover .post-title {
		color: var(--color-primary);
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

	.category {
		color: var(--color-text-secondary);
		font-size: 13px;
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
