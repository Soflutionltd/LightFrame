<!--
  LIGHTFRAME — Outils > Importer : reprise d'un site WordPress depuis son fichier d'export.
  Le fichier est lu dans le navigateur ; articles, pages, médias et commentaires partent par lots.
-->
<script lang="ts">
	import { page } from '$app/state';
	import { AppTopbar } from '#lib/components/app/index.js';
	import SiteCloneCard from '#lib/components/app/SiteCloneCard.svelte';
	import { Check, Copy, Loader2, TriangleAlert, Upload } from '#lib/components/icons.js';
	import type { SiteAiSettings } from '#lib/server/ai-chat/settings.js';
	import { ui } from '#lib/stores/ui.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { htmlToRichDoc, originalImageUrl, parseWxr, richDocToBlocks, rewriteUrls, type WxrEntry, type WxrSite } from '#lib/import/wordpress.js';
	import { postUrlPath } from '#lib/utils/blog.js';

	let { data }: { data: { siteSlug: string; monoSite: boolean; writable: boolean; aiSettings: SiteAiSettings | null } } = $props();
	let siteId = $derived(page.params.siteId ?? '');

	// Reprise d'un autre site par l'assistant : la page ne fait que préparer la demande à lui donner.
	let sourceAddress = $state('');
	let sourcePrompt = $derived(m.imp_site_prompt({ url: sourceAddress.trim() || 'https://…' }));

	async function copySourcePrompt() {
		try {
			await navigator.clipboard.writeText(sourcePrompt);
			ui.success(m.imp_site_copied());
		} catch {
			ui.error(m.imp_site_copy_failed());
		}
	}

	let site = $state.raw<WxrSite | null>(null);
	let fileError = $state('');
	let fileName = $state('');
	let options = $state({ posts: true, pages: true, media: true, comments: true });
	let phase = $state<'idle' | 'running' | 'done'>('idle');
	let step = $state('');
	let done = $state(0);
	let total = $state(0);
	let report = $state({ posts: 0, pages: 0, media: 0, comments: 0, skipped: 0, errors: [] as string[] });

	let counts = $derived(
		site
			? {
					posts: site.posts.length,
					pages: site.pages.length,
					media: site.media.length,
					comments: site.posts.reduce((sum, post) => sum + post.comments.length, 0)
				}
			: null
	);

	/** Code d'erreur du serveur en phrase lisible. */
	function reason(code: unknown): string {
		const value = String(code ?? '');
		if (value.startsWith('http_')) return m.imp_reason_http({ status: value.slice(5) });
		const known: Record<string, () => string> = { slug: m.imp_reason_slug, content: m.imp_reason_content, type: m.imp_reason_type, too_large: m.imp_reason_too_large, url: m.imp_reason_url };
		return known[value]?.() ?? value;
	}

	async function readFile(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		site = null;
		fileError = '';
		phase = 'idle';
		fileName = file?.name ?? '';
		if (!file) return;
		try {
			site = parseWxr(await file.text(), new DOMParser());
		} catch {
			fileError = m.imp_not_wxr();
		}
	}

	const WOOCOMMERCE_PAGES = new Set(['shop', 'cart', 'checkout', 'my-account', 'boutique', 'panier', 'commande', 'mon-compte']);

	async function send(kind: 'media' | 'post' | 'page', items: unknown[]): Promise<Array<Record<string, unknown>>> {
		const res = await fetch(`/api/sites/${siteId}/import/wordpress`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ kind, items })
		});
		if (!res.ok) {
			const body = (await res.json().catch(() => null)) as { message?: string } | null;
			throw new Error(body?.message || m.imp_batch_failed());
		}
		return ((await res.json()) as { results: Array<Record<string, unknown>> }).results;
	}

	function chunks<T>(list: T[], size: number): T[][] {
		const parts: T[][] = [];
		for (let index = 0; index < list.length; index += size) parts.push(list.slice(index, index + size));
		return parts;
	}

	async function run() {
		if (!site) return;
		const source = site;
		phase = 'running';
		report = { posts: 0, pages: 0, media: 0, comments: 0, skipped: 0, errors: [] };
		const posts = options.posts ? source.posts : [];
		// Pages de WooCommerce (boutique, panier…) : des coquilles sans contenu, que la boutique de LightFrame remplace.
		const pages = options.pages ? source.pages.filter((entry) => !WOOCOMMERCE_PAGES.has(entry.slug)) : [];
		report.skipped += options.pages ? source.pages.length - pages.length : 0;
		const media = options.media ? source.media : [];
		total = media.length + posts.length + pages.length;
		done = 0;

		// Adresses : média d'origine → fichier importé ; ancienne page → nouvelle adresse.
		const mediaUrls = new Map<string, string>();
		const mediaById = new Map<string, string>();
		const base = source.link.replace(/\/+$/, '');
		const links = new Map<string, string>();
		for (const post of posts) links.set(`${base}${post.oldPath}`, postUrlPath(post.slug));
		for (const entry of pages) links.set(`${base}${entry.oldPath}`, `/${entry.slug}`);

		try {
			step = m.imp_step_media();
			for (const part of chunks(media, 4)) {
				for (const result of await send('media', part)) {
					if (typeof result.newUrl === 'string' && typeof result.url === 'string') {
						mediaUrls.set(result.url, result.newUrl);
						mediaUrls.set(originalImageUrl(result.url), result.newUrl);
						if (typeof result.wpId === 'string') mediaById.set(result.wpId, result.newUrl);
						report.media += 1;
					} else {
						report.errors.push(m.imp_err_media({ id: String(result.wpId ?? '?'), reason: reason(result.error) }));
					}
				}
				done += part.length;
			}

			const convert = (entry: WxrEntry) => rewriteUrls(htmlToRichDoc(entry.html, new DOMParser()), mediaUrls, links);

			step = m.imp_step_posts();
			for (const part of chunks(posts, 3)) {
				const items = part.map((post) => ({
					title: post.title,
					slug: post.slug,
					status: post.status,
					date: post.date,
					excerpt: post.excerpt,
					contentDoc: convert(post),
					categories: post.categories,
					tags: post.tags,
					featuredImage: post.thumbnailWpId ? (mediaById.get(post.thumbnailWpId) ?? '') : '',
					oldPath: post.oldPath,
					comments: options.comments ? post.comments : []
				}));
				for (const [index, result] of (await send('post', items)).entries()) {
					if (result.skipped) report.skipped += 1;
					else if (result.id) {
						report.posts += 1;
						report.comments += Number(result.comments ?? 0);
					} else report.errors.push(m.imp_err_entry({ title: part[index].title, reason: reason(result.error) }));
				}
				done += part.length;
			}

			step = m.imp_step_pages();
			let next = 0;
			const id = () => `wp-${Date.now().toString(36)}-${(next++).toString(36)}`;
			for (const part of chunks(pages, 10)) {
				const items = part.map((entry) => ({ title: entry.title, slug: entry.slug, status: entry.status, blocks: richDocToBlocks(convert(entry), id), oldPath: entry.oldPath }));
				for (const [index, result] of (await send('page', items)).entries()) {
					if (result.skipped) report.skipped += 1;
					else if (result.id) report.pages += 1;
					else report.errors.push(m.imp_err_entry({ title: part[index].title, reason: reason(result.error) }));
				}
				done += part.length;
			}
		} catch (err) {
			report.errors.push(err instanceof Error ? err.message : m.imp_batch_failed());
		}
		phase = 'done';
	}
</script>

<svelte:head>
	<title>{m.imp_title()} — Lightframe</title>
</svelte:head>

<AppTopbar title={m.imp_title()} description={m.imp_description()} {siteId} siteSlug={data.siteSlug} monoSite={data.monoSite} />

<div class="wrap">
	<SiteCloneCard {siteId} writable={data.writable} initialAiSettings={data.aiSettings} />

	<details class="card mcp-details">
		<summary class="mcp-summary">{m.imp_site_title()}</summary>
		<p class="help">{m.imp_site_help()}</p>
		<h3>{m.imp_site_step_connect()}</h3>
		<p class="help"><a class="inline-link" href="../connect">{m.imp_site_connect_link()}</a></p>
		<h3>{m.imp_site_step_ask()}</h3>
		<label class="field">
			<span>{m.imp_site_url_label()}</span>
			<input type="url" inputmode="url" autocomplete="off" placeholder="https://" maxlength={2000} bind:value={sourceAddress} />
		</label>
		<p class="prompt">{sourcePrompt}</p>
		<button type="button" class="btn btn-primary" onclick={copySourcePrompt}>
			<Copy size={15} />
			{m.imp_site_copy()}
		</button>
		<p class="help">{m.imp_site_limits()}</p>
	</details>

	<h2 class="group-title">{m.imp_wp_title()}</h2>
	<section class="card">
		<h2>{m.imp_step_file()}</h2>
		<p class="help">{m.imp_file_help()}</p>
		<label class="file">
			<Upload size={16} />
			<span>{fileName || m.imp_choose()}</span>
			<input type="file" accept=".xml,text/xml,application/xml" onchange={readFile} disabled={phase === 'running'} />
		</label>
		{#if fileError}<p class="error" role="alert"><TriangleAlert size={14} /> {fileError}</p>{/if}
	</section>

	{#if site && counts}
		<section class="card">
			<h2>{m.imp_found({ title: site.title || site.link })}</h2>
			<div class="options">
				<label><input type="checkbox" bind:checked={options.posts} disabled={phase === 'running'} /> {m.imp_opt_posts({ n: counts.posts })}</label>
				<label><input type="checkbox" bind:checked={options.comments} disabled={phase === 'running' || !options.posts} /> {m.imp_opt_comments({ n: counts.comments })}</label>
				<label><input type="checkbox" bind:checked={options.pages} disabled={phase === 'running'} /> {m.imp_opt_pages({ n: counts.pages })}</label>
				<label><input type="checkbox" bind:checked={options.media} disabled={phase === 'running'} /> {m.imp_opt_media({ n: counts.media })}</label>
			</div>
			<p class="help">{m.imp_notes()}</p>
			{#if phase !== 'done'}
				<button type="button" class="btn primary" onclick={run} disabled={phase === 'running'}>
					{#if phase === 'running'}<Loader2 size={15} class="spin" />{/if}
					{phase === 'running' ? m.imp_running() : m.imp_start()}
				</button>
			{/if}
			{#if phase === 'running'}
				<div class="progress" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label={step}>
					<div class="progress-fill" style:width="{total ? Math.round((done / total) * 100) : 0}%"></div>
				</div>
				<p class="help">{step} · {done} / {total}</p>
			{/if}
		</section>
	{/if}

	{#if phase === 'done'}
		<section class="card" role="status">
			<h2><Check size={18} /> {m.imp_done()}</h2>
			<ul class="report">
				<li>{m.imp_rep_posts({ n: report.posts })}</li>
				<li>{m.imp_rep_pages({ n: report.pages })}</li>
				<li>{m.imp_rep_media({ n: report.media })}</li>
				<li>{m.imp_rep_comments({ n: report.comments })}</li>
				{#if report.skipped}<li>{m.imp_rep_skipped({ n: report.skipped })}</li>{/if}
			</ul>
			{#if report.errors.length}
				<details class="errors">
					<summary>{m.imp_rep_errors({ n: report.errors.length })}</summary>
					<ul>
						{#each report.errors as line, index (index)}<li>{line}</li>{/each}
					</ul>
				</details>
			{/if}
		</section>
	{/if}
</div>

<style>
	.wrap {
		display: grid;
		gap: 16px;
		max-width: 820px;
		padding: 32px 40px 64px;
	}

	.card {
		padding: 24px;
		border: 1px solid var(--color-border);
		border-radius: 16px;
		background: var(--color-bg-primary);
	}

	.mcp-details {
		padding: 16px 20px;
	}

	.mcp-summary {
		cursor: pointer;
		font-size: 14px;
		font-weight: 600;
		color: var(--color-text-secondary);
	}

	h2 {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 0 0 8px;
		font-size: 16px;
		font-weight: 700;
	}

	h3 {
		margin: 18px 0 0;
		font-size: 14px;
		font-weight: 600;
	}

	.inline-link {
		color: var(--color-primary);
		font-weight: 600;
		text-decoration: underline;
		text-underline-offset: 2px;
	}

	.group-title {
		margin: 16px 0 0;
	}

	.field {
		display: grid;
		gap: 6px;
		margin-top: 10px;
		font-size: 13px;
		color: var(--color-text-secondary);
	}

	.field input {
		padding: 10px 12px;
		border: 1px solid var(--color-border);
		border-radius: 10px;
		background: var(--color-bg-primary);
		color: var(--color-text-primary);
		font: inherit;
		font-size: 14px;
	}

	.field input:focus-visible {
		outline: 2px solid var(--color-primary);
		outline-offset: 1px;
	}

	.prompt {
		margin: 12px 0;
		padding: 12px 14px;
		border: 1px solid var(--color-border);
		border-radius: 12px;
		background: var(--color-bg-secondary);
		font-size: 14px;
		line-height: 1.55;
		color: var(--color-text-primary);
		user-select: all;
	}

	.help {
		margin: 8px 0 0;
		font-size: 13px;
		line-height: 1.55;
		color: var(--color-text-secondary);
	}

	.file {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		margin-top: 14px;
		padding: 10px 16px;
		border: 1px dashed var(--color-border);
		border-radius: 12px;
		font-size: 14px;
		font-weight: 600;
		cursor: pointer;
	}

	.file:focus-within {
		outline: 2px solid var(--color-primary);
		outline-offset: 2px;
	}

	/* Contrôle natif masqué : le libellé l'ouvre et affiche le fichier choisi. */
	.file input {
		position: absolute;
		width: 1px;
		height: 1px;
		opacity: 0;
		overflow: hidden;
	}

	.error {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 12px 0 0;
		font-size: 13px;
		color: var(--color-error);
	}

	.options {
		display: grid;
		gap: 10px;
		margin: 12px 0 4px;
		font-size: 14px;
	}

	.options label {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.options input {
		accent-color: var(--color-primary);
	}

	.btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		margin-top: 16px;
		padding: 10px 18px;
		border: 1px solid var(--color-primary);
		border-radius: 10px;
		background: var(--color-primary);
		color: var(--color-on-primary);
		font-size: 14px;
		font-weight: 600;
		cursor: pointer;
	}

	.btn:disabled {
		opacity: 0.7;
		cursor: default;
	}

	.btn :global(.spin) {
		animation: spin 1s linear infinite;
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}

	.progress {
		height: 8px;
		margin-top: 16px;
		border-radius: 999px;
		background: var(--color-bg-tertiary);
		overflow: hidden;
	}

	.progress-fill {
		height: 100%;
		background: var(--color-primary);
		transition: width 200ms ease;
	}

	.report {
		margin: 8px 0 0;
		padding-left: 18px;
		font-size: 14px;
		line-height: 1.8;
	}

	.errors {
		margin-top: 12px;
		font-size: 13px;
		color: var(--color-text-secondary);
	}

	@media (max-width: 640px) {
		.wrap {
			padding: 24px 20px 48px;
		}
	}
</style>
