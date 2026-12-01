<!--
  LIGHTFRAME — Aperçus de la page dans Google et sur les réseaux, et points à vérifier.
  Titre, description et image suivent la saisie ; le contenu (titres H1, images, texte)
  est lu dans le HTML de la dernière version enregistrée.
-->
<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { page as appPage } from '$app/state';
	import { Loader2, RotateCcw } from '#lib/components/icons.js';
	import type { Page, Site } from '#lib/types/index.js';
	import { auditFacts, fetchSeoFacts, type SeoFacts } from '#lib/utils/seo-audit.js';
	import { pageMetaDescription, pageMetaImage, pageMetaTitle } from '#lib/utils/seo-meta.js';
	import SeoChecks from '#lib/components/app/seo/SeoChecks.svelte';

	let {
		site,
		page,
		checkPath,
		revision,
		unsaved
	}: {
		site: Pick<Site, 'name' | 'seo_defaults' | 'custom_domain'>;
		page: Page;
		/** Chemin public de la page, `null` hors instance mono-site (pas de lecture du contenu). */
		checkPath: string | null;
		/** Change à chaque enregistrement : le contenu est relu. */
		revision: number;
		unsaved: boolean;
	} = $props();

	let title = $derived(pageMetaTitle(site, page));
	let description = $derived(pageMetaDescription(site, page));
	let image = $derived(pageMetaImage(site, page));
	let host = $derived(site.custom_domain?.replace(/^https?:\/\//, '').replace(/\/.*$/, '') || appPage.url.host);
	let crumbs = $derived(page.is_homepage ? [] : page.slug.split('/').filter(Boolean));

	let content = $state<SeoFacts | null>(null);
	let loading = $state(false);
	let failure = $state<string | null>(null);

	let latestRequest = 0;

	async function load(path: string) {
		const request = ++latestRequest;
		loading = true;
		failure = null;
		try {
			const facts = await fetchSeoFacts(`${path}${path.includes('?') ? '&' : '?'}lf-preview=1`, {
				cache: 'no-store'
			});
			if (request === latestRequest) content = facts;
		} catch (cause) {
			if (request !== latestRequest) return;
			content = null;
			failure = cause instanceof Error ? cause.message : m.sp_read_failed();
		} finally {
			if (request === latestRequest) loading = false;
		}
	}

	$effect(() => {
		void revision;
		if (checkPath) void load(checkPath);
	});

	const CONTENT_CHECKS = new Set(['h1', 'alt', 'content']);

	let checks = $derived.by(() => {
		const facts: SeoFacts = {
			h1Count: 1,
			imageCount: 0,
			imagesWithoutAlt: [],
			words: Number.MAX_SAFE_INTEGER,
			...content,
			title,
			description,
			ogImage: image,
			robots: page.seo?.noindex ? 'noindex' : ''
		};
		const all = auditFacts(facts);
		return content ? all : all.filter((check) => !CONTENT_CHECKS.has(check.id));
	});
</script>

<div class="seo-preview">
	<div class="block">
		<span class="block-label">{m.sp_google()}</span>
		<div class="serp">
			<div class="serp-site">
				<span class="serp-favicon" aria-hidden="true">{site.name.slice(0, 1).toUpperCase()}</span>
				<span class="serp-names">
					<span class="serp-name">{site.name}</span>
					<span class="serp-url">https://{host}{crumbs.length ? ` › ${crumbs.join(' › ')}` : ''}</span>
				</span>
			</div>
			<p class="serp-title">{title}</p>
			<p class="serp-desc">{description || m.sp_no_description()}</p>
		</div>
	</div>

	<div class="block">
		<span class="block-label">{m.sp_share()}</span>
		<div class="social">
			{#if image}
				<img class="social-image" src={image} alt="" loading="lazy" />
			{:else}
				<div class="social-image social-empty">{m.sp_no_image()}</div>
			{/if}
			<div class="social-text">
				<span class="social-host">{host}</span>
				<span class="social-title">{title}</span>
				{#if description}<span class="social-desc">{description}</span>{/if}
			</div>
		</div>
	</div>

	<div class="block">
		<div class="checks-head">
			<span class="block-label">{m.sp_checks()}</span>
			{#if checkPath}
				<button
					type="button"
					class="refresh"
					onclick={() => checkPath && load(checkPath)}
					disabled={loading}
					aria-label={m.sp_reload()}
					title={m.sp_reload()}
				>
					{#if loading}<Loader2 size={13} class="spin" />{:else}<RotateCcw size={13} />{/if}
				</button>
			{/if}
		</div>
		<SeoChecks {checks} />
		{#if failure}
			<p class="hint">{m.sp_unverified({ reason: failure })}</p>
		{:else if checkPath && unsaved}
			<p class="hint">{m.sp_stale()}</p>
		{/if}
	</div>
</div>

<style>
	.seo-preview {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.block {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.block-label {
		font-size: 12px;
		font-weight: 500;
		color: var(--color-text-secondary);
	}

	.serp {
		padding: 14px;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: #fff;
		font-family: Arial, ui-sans-serif, sans-serif;
	}

	.serp-site {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-bottom: 6px;
	}

	.serp-favicon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 26px;
		height: 26px;
		border-radius: 999px;
		background: #f1f3f4;
		color: #3c4043;
		font-size: 12px;
		font-weight: 700;
	}

	.serp-names {
		display: grid;
		min-width: 0;
	}

	.serp-name {
		font-size: 12px;
		color: #202124;
	}

	.serp-url {
		font-size: 11px;
		color: #4d5156;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.serp-title {
		margin: 0 0 4px;
		font-size: 16px;
		line-height: 1.3;
		color: #1a0dab;
		display: -webkit-box;
		-webkit-line-clamp: 1;
		line-clamp: 1;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	.serp-desc {
		margin: 0;
		font-size: 12.5px;
		line-height: 1.5;
		color: #4d5156;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	.social {
		overflow: hidden;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-bg-primary);
	}

	.social-image {
		display: block;
		width: 100%;
		aspect-ratio: 1.91 / 1;
		object-fit: cover;
		background: var(--color-bg-tertiary);
	}

	.social-empty {
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 12px;
		color: var(--color-text-muted);
	}

	.social-text {
		display: grid;
		gap: 2px;
		padding: 10px 12px;
		border-top: 1px solid var(--color-border);
	}

	.social-host {
		font-size: 11px;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--color-text-muted);
	}

	.social-title {
		font-size: 13.5px;
		font-weight: 600;
		color: var(--color-text-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.social-desc {
		font-size: 12px;
		color: var(--color-text-secondary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.checks-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.refresh {
		display: inline-flex;
		padding: 5px;
		border: 1px solid var(--color-border);
		border-radius: 8px;
		background: transparent;
		color: var(--color-text-secondary);
		cursor: pointer;
		transition: all var(--transition-fast);
	}

	.refresh:hover:not(:disabled) {
		background: var(--color-bg-tertiary);
		color: var(--color-text-primary);
	}

	.refresh:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 2px;
	}

	.hint {
		margin: 0;
		font-size: 12px;
		line-height: 1.5;
		color: var(--color-text-muted);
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
