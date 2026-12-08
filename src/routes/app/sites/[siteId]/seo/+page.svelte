<!--
  LIGHTFRAME — Référencement : vérification des pages, redirections, adresses introuvables, indexation.
-->
<script lang="ts">
	import { page } from '$app/state';
	import { AppTopbar } from '#lib/components/app/index.js';
	import SeoAudit from '#lib/components/app/seo/SeoAudit.svelte';
	import SeoRedirects from '#lib/components/app/seo/SeoRedirects.svelte';
	import SeoNotFound from '#lib/components/app/seo/SeoNotFound.svelte';
	import SeoIndexing from '#lib/components/app/seo/SeoIndexing.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	type Tab = 'audit' | 'redirects' | 'notfound' | 'indexing';

	let siteId = $derived(page.params.siteId ?? '');
	let basePath = $derived(data.monoSite ? '/admin' : `/app/sites/${siteId}`);
	const TABS: readonly Tab[] = ['audit', 'redirects', 'notfound', 'indexing'];
	const requestedTab = page.url.searchParams.get('onglet');
	let activeTab = $state<Tab>(TABS.find((tab) => tab === requestedTab) ?? 'audit');
	let redirectFrom = $state('');

	let tabs = $derived<Array<{ id: Tab; label: string; count?: number }>>(
		data.available
			? [
					{ id: 'audit', label: m.seo_tab_audit() },
					{ id: 'redirects', label: m.seo_tab_redirects(), count: data.redirects.length },
					{ id: 'notfound', label: m.seo_tab_notfound(), count: data.notFound.length },
					{ id: 'indexing', label: m.seo_tab_indexing() }
				]
			: []
	);

	function redirectNotFound(path: string) {
		redirectFrom = path;
		activeTab = 'redirects';
	}
</script>

<svelte:head>
	<title>{m.nav_seo()} — Lightframe</title>
</svelte:head>

<AppTopbar
	title={m.nav_seo()}
	description={m.seo_description()}
	{siteId}
	siteSlug={data.siteSlug}
	monoSite={data.monoSite}
/>

<div class="wrap">
	{#if !data.available}
		<p class="notice" role="status">
			{m.seo_no_db()}
		</p>
	{:else}
		<div class="tabs" role="tablist" aria-label={m.nav_seo()}>
			{#each tabs as tab (tab.id)}
				<button
					type="button"
					role="tab"
					id="seo-tab-{tab.id}"
					aria-selected={activeTab === tab.id}
					aria-controls="seo-panel"
					class="tab"
					class:active={activeTab === tab.id}
					onclick={() => (activeTab = tab.id)}
				>
					{tab.label}
					{#if tab.count}<span class="tab-count">{tab.count}</span>{/if}
				</button>
			{/each}
		</div>

		<div id="seo-panel" role="tabpanel" aria-labelledby="seo-tab-{activeTab}">
			{#if activeTab === 'audit'}
				{#if data.auditable}
					<SeoAudit
						audit={data.audit}
						paths={data.auditPaths}
						batch={data.analyzeBatch}
						{basePath}
						canFix={data.canManage}
						fixRanges={data.fixRanges}
					/>
				{:else}
					<p class="notice-soft">{m.seo_audit_unavailable()}</p>
				{/if}
			{:else if activeTab === 'redirects'}
				<SeoRedirects
					bind:from={redirectFrom}
					redirects={data.redirects}
					livePages={data.livePages}
					canManage={data.canManage}
					notFoundCount={data.notFound.length}
					onshownotfound={() => (activeTab = 'notfound')}
				/>
			{:else if activeTab === 'notfound'}
				<SeoNotFound entries={data.notFound} livePages={data.livePages} canManage={data.canManage} onredirect={redirectNotFound} />
			{:else}
				<SeoIndexing
					origin={data.origin}
					indexNow={data.indexNow}
					canManage={data.canManage}
					result={form?.action === 'submitAll' ? (form as { status: number; count: number } | { message: string }) : null}
				/>
			{/if}
		</div>
	{/if}
</div>

<style>
	.wrap {
		padding: 32px 40px 64px;
		max-width: 1040px;
	}

	.notice {
		margin: 0;
		padding: 14px 18px;
		border-radius: 12px;
		border: 1px solid var(--color-error);
		background: var(--color-error-bg);
		color: var(--color-error);
		font-size: 14px;
		line-height: 1.6;
	}

	.notice-soft {
		margin: 0;
		max-width: 62ch;
		font-size: 14px;
		line-height: 1.6;
		color: var(--color-text-secondary);
	}

	.tabs {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		width: fit-content;
		max-width: 100%;
		margin-bottom: 32px;
		padding: 4px;
		border: 1px solid var(--color-border);
		border-radius: 999px;
		background: var(--color-bg-primary);
	}

	.tab {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		padding: 8px 16px;
		border: none;
		border-radius: 999px;
		background: transparent;
		color: var(--color-text-secondary);
		font: 500 13px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
		transition:
			background 180ms ease,
			color 180ms ease;
	}

	.tab:hover {
		background: var(--color-bg-tertiary);
		color: var(--color-text-primary);
	}

	.tab:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 2px;
	}

	.tab.active {
		background: var(--color-text-primary);
		color: var(--color-bg-primary);
	}

	.tab-count {
		font-size: 11px;
		opacity: 0.7;
	}

	@media (max-width: 640px) {
		.wrap {
			padding: 24px 16px 48px;
		}

		.tabs {
			border-radius: 16px;
		}
	}
</style>
