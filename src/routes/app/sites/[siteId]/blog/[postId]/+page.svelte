<!--
  LIGHTFRAME — Blog post editor
-->
<script lang="ts">
	import { page } from '$app/state';
	import { browser } from '$app/env';
	import { AppTopbar } from '#lib/components/app/index.js';
	import RichTextEditor from '#lib/components/app/RichTextEditor.svelte';
	import { ArrowLeft, Check, Loader2, TriangleAlert } from '#lib/components/icons.js';
	import { plainToRichDoc, richDocToPlain, type RichDoc } from '#lib/utils/rich-text.js';
	import { getPost, updatePost, isSupabaseConfigured, type Post } from '#lib/supabase/index.js';
	import { tick } from 'svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/i18n.js';
	import { fromLocalInput, isScheduled, toLocalInput } from '#lib/utils/publish-date.js';
	import { withDraft } from '#lib/utils/post-draft.js';
	import { ui } from '#lib/stores/ui.svelte.js';
	import { trackUnsavedWork } from '#lib/utils/unsaved-work.svelte.js';

	let { data } = $props();
	let siteId = $derived(page.params.siteId ?? '');
	let postId = $derived(page.params.postId ?? '');
	let useServerApi = $derived(Boolean(data.writable));

	const DEMO_STORAGE_KEY = (id: string) => `lightframe_demo_posts_${id}`;

	function readDemoList(sid: string): Post[] {
		if (!browser) return [];
		try {
			const raw = sessionStorage.getItem(DEMO_STORAGE_KEY(sid));
			if (raw) return JSON.parse(raw) as Post[];
		} catch {
			/* ignore */
		}
		return [];
	}

	function writeDemoList(sid: string, list: Post[]) {
		if (!browser) return;
		sessionStorage.setItem(DEMO_STORAGE_KEY(sid), JSON.stringify(list));
	}

	function upsertDemoPost(sid: string, next: Post) {
		const list = readDemoList(sid);
		const i = list.findIndex((p) => p.id === next.id);
		if (i >= 0) list[i] = next;
		else list.unshift(next);
		writeDemoList(sid, list);
	}

	function slugify(value: string): string {
		const s = value
			.toLowerCase()
			.normalize('NFD')
			.replace(/\p{M}/gu, '')
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '');
		return s || 'untitled';
	}

	/** Slug posé à la création (`untitled-<horodatage>`) : il suit le titre tant qu’on ne le touche pas. */
	function isPlaceholderSlug(value: string): boolean {
		return /^untitled-\d+$/.test(value);
	}

	let title = $state('');
	let slug = $state('');
	/** Corps de l'article ; `bodyTouched` : modifié depuis l'ouverture, donc à enregistrer. */
	let contentDoc = $state.raw<RichDoc>({ type: 'doc', content: [] });
	let bodyTouched = $state(false);
	let saveState = $state<'saved' | 'saving' | 'failed'>('saved');
	/** Une saisie attend les 2 s de l'enregistrement automatique. */
	let saveQueued = $state(false);

	// Saisie pas encore enregistrée : fermer l'onglet demande confirmation, et le
	// rechargement vers une nouvelle version attend la fin de l'enregistrement.
	$effect(() => trackUnsavedWork(() => saveQueued || saveState !== 'saved' || conflict !== null));
	let category = $state('');
	let tagsInput = $state('');
	let featuredImage = $state('');
	let status = $state<'draft' | 'published'>('draft');
	/** Date de publication, dans l'heure du navigateur (champ `datetime-local`). */
	let publishedAtInput = $state('');
	/** La date n'est envoyée que si elle a été changée : le champ arrondit à la minute. */
	let dateTouched = $state(false);
	/** Fuseau du navigateur : l'heure saisie y est lue (lu après l'hydratation, il diffère du serveur). */
	let timeZone = $state('');
	$effect(() => {
		timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
	});
	let publishedAtIso = $derived(fromLocalInput(publishedAtInput));
	let scheduledLabel = $derived(
		status === 'published' && isScheduled(publishedAtIso)
			? new Intl.DateTimeFormat(getLocale(), { dateStyle: 'long', timeStyle: 'short' }).format(new Date(publishedAtIso as string))
			: ''
	);

	let slugManual = $state(false);
	let loadReady = $state(false);

	/** Révision lue sur le serveur : chaque écriture la renvoie, une révision périmée est refusée. */
	let revision = $state<number | undefined>(undefined);
	/** Statut enregistré (et non le choix en cours) : un article en ligne s'écrit dans son brouillon. */
	let liveStatus = $state<'draft' | 'published'>('draft');
	let hasDraft = $state(false);
	/** Version enregistrée par quelqu'un d'autre, quand une écriture a été refusée. */
	let conflict = $state<Post | null>(null);
	let busy = $state(false);
	interface VersionRow {
		id: string;
		kind: 'publish' | 'restore';
		createdAt: string;
		author: string;
		title: string;
	}
	let versions = $state<VersionRow[]>([]);
	/** Les écritures partent l'une après l'autre : chacune porte la révision rendue par la précédente. */
	let queue: Promise<void> = Promise.resolve();

	/** Remplit l'éditeur avec un article du serveur, son brouillon compris. */
	function applyRow(row: Post) {
		const shown = withDraft(row, row.draft);
		title = shown.title;
		slug = shown.slug;
		contentDoc = shown.content_doc ?? plainToRichDoc(shown.content ?? '');
		category = shown.category ?? '';
		tagsInput = tagsToInput(shown.tags ?? []);
		featuredImage = shown.featured_image ?? '';
		status = row.status;
		publishedAtInput = toLocalInput(row.published_at);
		dateTouched = false;
		bodyTouched = false;
		slugManual = !isPlaceholderSlug(shown.slug) && shown.slug !== slugify(shown.title);
		acceptRow(row);
	}

	/** Prend en compte la réponse du serveur sans toucher à la saisie en cours. */
	function acceptRow(row: Post) {
		revision = row.revision;
		liveStatus = row.status;
		hasDraft = Boolean(row.draft);
	}

	async function loadVersions(sid: string, pid: string) {
		const res = await fetch(`/api/sites/${sid}/posts/${pid}/draft`);
		if (res.ok) versions = ((await res.json()) as { versions: VersionRow[] }).versions;
	}

	/** Action sur le brouillon (mettre à jour, abandonner, restaurer) ; un refus s'affiche. */
	async function draftAction(action: 'publish' | 'discard' | 'restore', versionId?: string): Promise<Post | null> {
		busy = true;
		try {
			await queue;
			const res = await fetch(`/api/sites/${siteId}/posts/${postId}/draft`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ action, revision, versionId })
			});
			const body = (await res.json().catch(() => ({}))) as Post & { message?: string; post?: Post };
			if (res.status === 409 && body.post) {
				conflict = body.post;
				return null;
			}
			if (!res.ok) throw new Error(body.message || m.post_action_failed());
			return body;
		} catch (err) {
			ui.error(err instanceof Error ? err.message : m.post_action_failed());
			return null;
		} finally {
			busy = false;
		}
	}

	async function updateLive() {
		const published = await draftAction('publish');
		if (!published) return;
		acceptRow(published);
		ui.success(m.post_updated());
		void loadVersions(siteId, postId);
	}

	async function discardChanges() {
		if (!confirm(m.post_discard_confirm())) return;
		const row = await draftAction('discard');
		if (row) applyRow(row);
	}

	async function restoreVersion(id: string) {
		const row = await draftAction('restore', id);
		if (!row) return;
		applyRow(row);
		ui.success(row.status === 'published' ? m.post_restored_draft() : m.post_restored());
		void loadVersions(siteId, postId);
	}

	function reloadFromServer() {
		if (conflict) applyRow(conflict);
		conflict = null;
	}

	/** Garde la saisie en cours : elle repart sur la révision enregistrée par l'autre personne. */
	function keepMine() {
		if (!conflict) return;
		revision = conflict.revision;
		conflict = null;
		void putPost(siteId, postId, buildPostPayload());
	}

	function tagsToInput(tags: string[]) {
		return (tags ?? []).join(', ');
	}

	function parseTags(raw: string): string[] {
		return raw
			.split(',')
			.map((t) => t.trim())
			.filter(Boolean);
	}

	/** Envoi au serveur : `published_at` à null remet la date à celle de la mise en ligne. */
	type PostPayload = Partial<Omit<Post, 'published_at'>> & { published_at?: string | null };

	function buildPostPayload(): PostPayload {
		// Un article ouvert sans toucher à son texte garde son corps tel qu'il est en base.
		const body = bodyTouched ? { content_doc: contentDoc, content: richDocToPlain(contentDoc) } : {};
		return {
			title,
			slug,
			...body,
			category: category.trim(),
			tags: parseTags(tagsInput),
			featured_image: featuredImage.trim(),
			status,
			// Vide : la date reste celle de la première mise en ligne, posée par le serveur.
			...(dateTouched ? { published_at: publishedAtIso } : {})
		};
	}

	$effect(() => {
		const sid = siteId;
		const pid = postId;
		if (!sid || !pid) return;

		loadReady = false;
		slugManual = false;
		bodyTouched = false;

		void (async () => {
			if (data.writable && data.post) {
				applyRow(data.post as Post);
				void loadVersions(sid, pid);
				await tick();
				loadReady = true;
				return;
			}

			if (!isSupabaseConfigured) {
				const list = readDemoList(sid);
				let row = list.find((p) => p.id === pid);
				if (!row) {
					const now = new Date().toISOString();
					row = {
						id: pid,
						site_id: sid,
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
					upsertDemoPost(sid, row);
				}
				title = row.title;
				slug = row.slug;
				contentDoc = row.content_doc ?? plainToRichDoc(row.content ?? '');
				category = row.category ?? '';
				tagsInput = tagsToInput(row.tags ?? []);
				featuredImage = row.featured_image ?? '';
				status = row.status;
				publishedAtInput = toLocalInput(row.published_at);
				dateTouched = false;
				slugManual =
					!isPlaceholderSlug(row.slug) && row.slug !== slugify(row.title);
				await tick();
				loadReady = true;
				return;
			}

			const row = await getPost(pid);
			if (row) {
				title = row.title;
				slug = row.slug;
				contentDoc = row.content_doc ?? plainToRichDoc(row.content ?? '');
				category = row.category ?? '';
				tagsInput = tagsToInput(row.tags ?? []);
				featuredImage = row.featured_image ?? '';
				status = row.status;
				publishedAtInput = toLocalInput(row.published_at);
				dateTouched = false;
				slugManual =
					!isPlaceholderSlug(row.slug) && row.slug !== slugify(row.title);
			} else {
				title = '';
				slug = '';
				contentDoc = { type: 'doc', content: [] };
				category = '';
				tagsInput = '';
				featuredImage = '';
				status = 'draft';
				publishedAtInput = '';
				dateTouched = false;
				slugManual = false;
			}
			await tick();
			loadReady = true;
		})();
	});

	$effect(() => {
		if (!loadReady) return;
		if (slugManual) return;
		const t = title;
		slug = slugify(t);
	});

	$effect(() => {
		if (!loadReady) return;

		title;
		slug;
		contentDoc;
		category;
		tagsInput;
		featuredImage;
		status;
		publishedAtInput;

		saveQueued = true;
		const timer = setTimeout(() => {
			saveQueued = false;
			const payload = buildPostPayload();
			const sid = siteId;
			const pid = postId;

			if (useServerApi) {
				void putPost(sid, pid, payload);
				return;
			}

			if (!isSupabaseConfigured) {
				const list = readDemoList(sid);
				const existing = list.find((p) => p.id === pid);
				const now = new Date().toISOString();
				const merged: Post = {
					id: pid,
					site_id: sid,
					title: payload.title ?? existing?.title ?? m.common_untitled(),
					slug: payload.slug ?? existing?.slug ?? 'untitled',
					content: payload.content ?? existing?.content ?? '',
					content_doc: payload.content_doc ?? existing?.content_doc ?? null,
					excerpt: payload.excerpt ?? existing?.excerpt ?? '',
					featured_image: payload.featured_image ?? '',
					category: payload.category ?? '',
					tags: payload.tags ?? [],
					status: payload.status ?? 'draft',
					published_at:
						payload.status === 'published'
							? existing?.published_at ?? now
							: existing?.published_at,
					created_at: existing?.created_at ?? now,
					updated_at: now
				};
				upsertDemoPost(sid, merged);
				return;
			}

			void updatePost(pid, {
				title: payload.title,
				slug: payload.slug,
				content: payload.content,
				content_doc: payload.content_doc,
				category: payload.category,
				tags: payload.tags,
				featured_image: payload.featured_image,
				status: payload.status
			});
		}, 2000);

		return () => {
			clearTimeout(timer);
			saveQueued = false;
		};
	});

	/** Enregistre l'article sur le serveur ; un échec reste affiché au lieu de passer inaperçu. */
	function putPost(sid: string, pid: string, payload: PostPayload): Promise<void> {
		queue = queue.then(async () => {
			// Pendant un conflit, rien ne part : la personne choisit d'abord quelle version garder.
			if (conflict) return;
			saveState = 'saving';
			try {
				const res = await fetch(`/api/sites/${sid}/posts/${pid}`, {
					method: 'PUT',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ ...payload, revision })
				});
				const body = (await res.json().catch(() => null)) as (Post & { post?: Post }) | null;
				if (res.status === 409 && body?.post) {
					conflict = body.post;
					saveState = 'failed';
					return;
				}
				saveState = res.ok ? 'saved' : 'failed';
				if (res.ok && body) acceptRow(body);
			} catch {
				saveState = 'failed';
			}
		});
		return queue;
	}

	async function handlePublish() {
		const sid = siteId;
		const pid = postId;
		if (useServerApi && liveStatus === 'published') {
			// Article en ligne : la saisie part d'abord dans le brouillon, puis le brouillon est publié.
			await putPost(sid, pid, buildPostPayload());
			if (!conflict) await updateLive();
			return;
		}
		status = 'published';
		const payload = { ...buildPostPayload(), status: 'published' as const };

		if (useServerApi) {
			await putPost(sid, pid, payload);
			return;
		}

		if (!isSupabaseConfigured) {
			const list = readDemoList(sid);
			const existing = list.find((p) => p.id === pid);
			const now = new Date().toISOString();
			const merged: Post = {
				id: pid,
				site_id: sid,
				title: payload.title ?? existing?.title ?? m.common_untitled(),
				slug: payload.slug ?? existing?.slug ?? 'untitled',
				content: payload.content ?? existing?.content ?? '',
				content_doc: payload.content_doc ?? existing?.content_doc ?? null,
				excerpt: existing?.excerpt ?? '',
				featured_image: payload.featured_image ?? '',
				category: payload.category ?? '',
				tags: payload.tags ?? [],
				status: 'published',
				published_at: now,
				created_at: existing?.created_at ?? now,
				updated_at: now
			};
			upsertDemoPost(sid, merged);
			return;
		}

		await updatePost(pid, payload);
	}

	function onSlugInput() {
		slugManual = true;
	}
</script>

<svelte:head>
	<title>{title || m.post_editor_post()} | {m.nav_posts()} | Lightframe</title>
</svelte:head>

<AppTopbar title={m.post_editor_title()} description={m.post_editor_description()} siteId={siteId} siteSlug={data.siteSlug} monoSite={data.monoSite} />

<div class="editor-shell">
	<div class="editor-head">
		<a href="/app/sites/{siteId}/blog" class="back-link">
			<ArrowLeft size={18} />
			{m.post_editor_back()}
		</a>
		{#if useServerApi}
			<p class={['save-state', saveState]} role="status">
				{#if saveState === 'saving'}
					<span class="spin"><Loader2 size={14} /></span> {m.ed_state_saving()}
				{:else if saveState === 'failed'}
					<TriangleAlert size={14} /> {m.post_save_failed()}
				{:else}
					<Check size={14} /> {m.ed_state_saved()}
				{/if}
			</p>
		{/if}
	</div>

	{#if conflict}
		<div class="conflict" role="alert">
			<p><strong>{m.post_conflict()}</strong> {m.post_conflict_body()}</p>
			<div class="conflict-actions">
				<button type="button" class="ghost-btn" onclick={reloadFromServer}>{m.post_conflict_reload()}</button>
				<button type="button" class="ghost-btn" onclick={keepMine}>{m.post_conflict_keep()}</button>
			</div>
		</div>
	{/if}

	<div class="editor-grid">
		<div class="editor-main">
			<input
				class="title-input"
				type="text"
				placeholder={m.common_title()}
				bind:value={title}
				aria-label={m.common_title()}
			/>
			<input
				class="slug-input"
				type="text"
				placeholder={m.post_editor_slug_placeholder()}
				bind:value={slug}
				oninput={onSlugInput}
				aria-label={m.common_slug()}
			/>
			{#if loadReady}
				{#key postId}
					<RichTextEditor
						value={contentDoc}
						{siteId}
						label={m.common_content()}
						placeholder={m.post_editor_content_placeholder()}
						onchange={(doc) => {
							contentDoc = doc;
							bodyTouched = true;
						}}
					/>
				{/key}
			{/if}
		</div>

		<aside class="editor-sidebar">
			<div class="side-card">
				<label class="field-label" for="category">{m.common_category()}</label>
				<input id="category" class="field-input" type="text" bind:value={category} />
			</div>
			<div class="side-card">
				<label class="field-label" for="tags">{m.nav_tags()}</label>
				<input
					id="tags"
					class="field-input"
					type="text"
					placeholder={m.post_editor_tags_placeholder()}
					bind:value={tagsInput}
				/>
			</div>
			<div class="side-card">
				<label class="field-label" for="featured">{m.post_editor_featured_image()}</label>
				<input id="featured" class="field-input" type="url" bind:value={featuredImage} />
			</div>
			<div class="side-card">
				<span class="field-label">{m.common_status()}</span>
				<div class="status-toggle">
					<button
						type="button"
						class="status-btn"
						class:active={status === 'draft'}
						onclick={() => (status = 'draft')}
					>
						{m.common_draft()}
					</button>
					<button
						type="button"
						class="status-btn"
						class:active={status === 'published'}
						onclick={() => (status = 'published')}
					>
						{m.blog_status_published()}
					</button>
				</div>
			</div>
			<div class="side-card">
				<label class="field-label" for="published-at">{m.post_date_label()}{#if timeZone}<span class="field-zone">({timeZone})</span>{/if}</label>
				<input id="published-at" class="field-input" type="datetime-local" bind:value={publishedAtInput} oninput={() => (dateTouched = true)} aria-describedby="published-at-hint" />
				<p id="published-at-hint" class="field-hint">{scheduledLabel ? m.post_scheduled_for({ date: scheduledLabel }) : m.post_date_hint()}</p>
			</div>
			{#if useServerApi && liveStatus === 'published' && status === 'published'}
				<div class="side-card live-card">
					<p class="field-hint live-hint">{hasDraft ? m.post_unpublished_changes() : m.post_live_hint()}</p>
					<button type="button" class="publish-btn" onclick={handlePublish} disabled={busy || !hasDraft}>{m.post_update()}</button>
					{#if hasDraft}
						<button type="button" class="ghost-btn" onclick={discardChanges} disabled={busy}>{m.post_discard()}</button>
					{/if}
				</div>
			{:else}
				<button type="button" class="publish-btn" onclick={handlePublish} disabled={busy}>{m.post_editor_publish()}</button>
			{/if}
			{#if useServerApi}
				<div class="side-card">
					<span class="field-label">{m.post_versions()}</span>
					{#if versions.length === 0}
						<p class="field-hint">{m.post_versions_empty()}</p>
					{:else}
						<ul class="versions">
							{#each versions.slice(0, 10) as version (version.id)}
								<li>
									<span class="version-meta">
										<span>{new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(version.createdAt))}</span>
										<span class="version-by">{version.kind === 'restore' ? m.post_version_restore() : m.post_version_publish()}{version.author ? ` · ${version.author}` : ''}</span>
									</span>
									<button type="button" class="link-btn" onclick={() => restoreVersion(version.id)} disabled={busy}>{m.post_restore()}</button>
								</li>
							{/each}
						</ul>
					{/if}
				</div>
			{/if}
		</aside>
	</div>
</div>

<style>
	.editor-shell {
		padding: 32px;
		max-width: 1280px;
		margin: 0 auto;
	}

	.back-link {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		margin-bottom: 24px;
		font-size: 14px;
		font-weight: 500;
		color: var(--color-text-secondary);
		text-decoration: none;
		transition: color var(--transition-fast);
	}

	.back-link:hover {
		color: var(--color-primary);
	}

	.editor-grid {
		display: flex;
		flex-direction: column;
		gap: 24px;
	}

	@media (min-width: 1024px) {
		.editor-grid {
			flex-direction: row;
			align-items: flex-start;
		}

		.editor-main {
			flex: 0 0 70%;
			max-width: 70%;
		}

		.editor-sidebar {
			flex: 0 0 30%;
			max-width: 30%;
		}
	}

	.editor-main {
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.title-input {
		width: 100%;
		border: none;
		background: transparent;
		font-size: clamp(1.75rem, 4vw, 2.25rem);
		font-weight: 700;
		letter-spacing: -0.025em;
		line-height: 1.15;
		color: var(--color-text-primary);
		outline: none;
	}

	.title-input::placeholder {
		color: var(--color-text-muted);
	}

	.slug-input {
		width: 100%;
		padding: 10px 14px;
		border-radius: var(--radius-md);
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
		font-family: var(--font-mono);
		font-size: 13px;
		color: var(--color-text-secondary);
		outline: none;
	}

	.slug-input:focus {
		border-color: var(--color-primary);
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary) 12%, transparent);
	}

	.editor-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 8px 16px;
	}

	.save-state {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		margin: 0;
		font-size: 12px;
		color: var(--color-text-muted);
	}

	.save-state.failed {
		color: var(--color-error);
	}

	.save-state .spin {
		display: inline-flex;
		animation: save-spin 1s linear infinite;
	}

	@keyframes save-spin {
		to {
			transform: rotate(360deg);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.save-state .spin {
			animation: none;
		}
	}

	.editor-sidebar {
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.side-card {
		padding: 16px;
		background: var(--color-bg-primary);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow-xs);
	}

	.field-label {
		display: block;
		font-size: 12px;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--color-text-muted);
		margin-bottom: 8px;
	}

	.field-zone {
		margin-left: 0.4em;
		font-weight: 400;
		text-transform: none;
		letter-spacing: 0;
	}

	.field-hint {
		margin: 8px 0 0;
		font-size: 12px;
		line-height: 1.5;
		color: var(--color-text-muted);
	}

	.field-input {
		width: 100%;
		padding: 10px 12px;
		border-radius: var(--radius-md);
		border: 1px solid var(--color-border);
		font-size: 14px;
		color: var(--color-text-primary);
		background: var(--color-bg-secondary);
		outline: none;
	}

	.field-input:focus {
		border-color: var(--color-primary);
	}

	.status-toggle {
		display: flex;
		gap: 8px;
	}

	.status-btn {
		flex: 1;
		padding: 10px 12px;
		border-radius: var(--radius-md);
		border: 1px solid var(--color-border);
		background: var(--color-bg-secondary);
		font-size: 13px;
		font-weight: 600;
		color: var(--color-text-secondary);
		cursor: pointer;
		transition: all var(--transition-fast);
	}

	.status-btn.active {
		background: var(--color-primary);
		border-color: var(--color-primary);
		color: var(--color-on-primary);
	}

	.publish-btn {
		width: 100%;
		padding: 12px 16px;
		border: none;
		border-radius: var(--radius-md);
		background: var(--color-primary);
		color: var(--color-on-primary);
		font-size: 15px;
		font-weight: 600;
		cursor: pointer;
		transition: all var(--transition-fast);
		box-shadow: 0 1px 3px color-mix(in srgb, var(--color-primary) 35%, transparent);
	}

	.publish-btn:hover {
		filter: brightness(1.05);
		transform: translateY(-1px);
	}

	.publish-btn:disabled {
		opacity: 0.55;
		cursor: default;
		transform: none;
	}

	.live-card {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.live-hint {
		margin: 0;
	}

	.ghost-btn {
		padding: 10px 14px;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: transparent;
		color: var(--color-text-primary);
		font-size: 13px;
		font-weight: 600;
		cursor: pointer;
	}

	.ghost-btn:disabled {
		opacity: 0.55;
		cursor: default;
	}

	.conflict {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		margin-bottom: 20px;
		padding: 14px 16px;
		border: 1px solid color-mix(in srgb, var(--color-warning, #b45309) 40%, transparent);
		border-radius: var(--radius-lg, 12px);
		background: color-mix(in srgb, var(--color-warning, #b45309) 8%, transparent);
		font-size: 14px;
		line-height: 1.5;
	}

	.conflict p {
		margin: 0;
		flex: 1 1 320px;
	}

	.conflict-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.versions {
		margin: 8px 0 0;
		padding: 0;
		list-style: none;
	}

	.versions li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding: 8px 0;
		border-top: 1px solid var(--color-border);
		font-size: 13px;
	}

	.version-meta {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}

	.version-by {
		color: var(--color-text-muted);
		font-size: 12px;
	}

	.link-btn {
		flex-shrink: 0;
		padding: 0;
		border: 0;
		background: none;
		color: var(--color-primary);
		font-size: 13px;
		font-weight: 600;
		cursor: pointer;
	}

	.link-btn:disabled {
		opacity: 0.55;
		cursor: default;
	}
</style>
