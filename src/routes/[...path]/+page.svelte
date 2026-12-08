<!-- LIGHTFRAME — Rendu d'une sous-page du site (instance mono-site). -->
<script lang="ts">
	import SitePage from '#lib/components/public/SitePage.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<SitePage
	site={data.site}
	page={data.page}
	artworks={data.artworks}
	posts={data.posts}
	collections={data.collections}
	menus={data.menus}
	editable={data.editable}
	pageId={data.pageId}
	preview={data.preview}
	structuredData={data.structuredData}
	i18n={data.i18n}
/>
