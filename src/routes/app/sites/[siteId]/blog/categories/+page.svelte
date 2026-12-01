<!--
  LIGHTFRAME — Catégories des articles.
-->
<script lang="ts">
	import { page } from '$app/state';
	import { AppTopbar } from '#lib/components/app/index.js';
	import TaxonomyManager from '#lib/components/app/TaxonomyManager.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let siteId = $derived(page.params.siteId ?? '');
</script>

<svelte:head>
	<title>{m.nav_categories()} | Lightframe</title>
</svelte:head>

<AppTopbar title={m.nav_categories()} description={m.taxo_categories_description()} {siteId} siteSlug={data.siteSlug} monoSite={data.monoSite} />

<div class="wrap">
	<TaxonomyManager
		terms={data.terms}
		canEdit={data.canEdit}
		{form}
		kind="category"
		emptyText={m.taxo_categories_empty()}
	/>
</div>

<style>
	.wrap {
		display: flex;
		flex-direction: column;
		gap: 16px;
		padding: 32px 40px 64px;
		max-width: 860px;
	}

	@media (max-width: 768px) {
		.wrap {
			padding: 20px 16px 48px;
		}
	}
</style>
