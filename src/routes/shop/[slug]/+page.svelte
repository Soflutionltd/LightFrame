<!-- LIGHTFRAME — Fiche d'un produit, dans le gabarit du site. -->
<script lang="ts">
	import SitePage from '#lib/components/public/SitePage.svelte';
	import ProductDetail from '#lib/components/shop/ProductDetail.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<SitePage site={data.site} page={data.page} artworks={data.artworks} posts={data.posts} menus={data.menus} editable={'fallback' in data ? data.editable : false} pageId={data.pageId} preview={data.preview} structuredData={data.structuredData} i18n={data.i18n}>
	{#if !('fallback' in data)}
		<ProductDetail product={data.product} currency={data.currency} />
	{/if}
</SitePage>
