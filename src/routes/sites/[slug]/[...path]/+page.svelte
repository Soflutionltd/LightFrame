<!--
  LIGHTFRAME — Published site renderer (public)
-->
<script lang="ts">
	import { components } from '#lib/utils/widgets.js';
	import Section from '#lib/components/widgets/Section.svelte';
	import Container from '#lib/components/widgets/Container.svelte';
	import Grid from '#lib/components/widgets/Grid.svelte';
	import ArtworkGrid from '#lib/components/widgets/ArtworkGrid.svelte';
	import { PenSquare } from '#lib/components/icons.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { Block } from '#lib/types/index.js';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	/** Le bouton « Modifier » ouvre le constructeur complet sur cette page. */
	let editorHref = $derived(`/app/sites/${data.site.id}/editor?page=${encodeURIComponent(data.pageId)}`);

	let metaTitle = $derived(
		data.page.seo?.title ?? data.site.seo_defaults?.title ?? data.site.name
	);
	let metaDescription = $derived(
		data.page.seo?.description ??
			data.site.seo_defaults?.description ??
			''
	);
	let metaImage = $derived(
		data.page.seo?.image ?? data.site.seo_defaults?.image ?? ''
	);

	function resolveWidget(name: string) {
		const key = Object.keys(components).find((k) => k.toLowerCase() === name.toLowerCase());
		return key ? components[key] : null;
	}

	/** Per-site theme: turn global_styles into CSS variables consumed by widgets. */
	let themeVars = $derived.by(() => {
		const gs = (data.site.global_styles ?? {}) as {
			colors?: Record<string, string>;
			fonts?: Record<string, string>;
			borderRadius?: string;
		};
		const c = gs.colors ?? {};
		const f = gs.fonts ?? {};
		const entries: Array<[string, string | undefined]> = [
			['--site-bg', c.background],
			['--site-text', c.text],
			['--site-muted', c.muted],
			['--site-primary', c.primary],
			['--site-accent', c.accent],
			['--site-border', c.border],
			['--site-font-heading', f.heading],
			['--site-font-body', f.body],
			['--site-radius', gs.borderRadius]
		];
		return entries
			.filter((e): e is [string, string] => Boolean(e[1]))
			.map(([k, v]) => `${k}: ${v}`)
			.join('; ');
	});

</script>

<svelte:head>
	<title>{metaTitle}</title>
	<meta name="description" content={metaDescription} />
	<meta property="og:title" content={metaTitle} />
	<meta property="og:description" content={metaDescription} />
	{#if metaImage}
		<meta property="og:image" content={metaImage} />
	{/if}
</svelte:head>

<main class="published-root" style={themeVars}>
	{#snippet renderBlocks(blocks: Block[])}
		{#each blocks as block (block.id)}
			{@const Cmp = resolveWidget(block.component)}
			{#if Cmp}
				{#if block.children?.length && Cmp === Section}
					<Section {...block.props} styles={block.styles}>
						{#snippet children()}
							{@render renderBlocks(block.children ?? [])}
						{/snippet}
					</Section>
				{:else if block.children?.length && Cmp === Container}
					<Container {...block.props} styles={block.styles}>
						{#snippet children()}
							{@render renderBlocks(block.children ?? [])}
						{/snippet}
					</Container>
				{:else if block.children?.length && Cmp === Grid}
					<Grid {...block.props} styles={block.styles}>
						{#snippet children()}
							{@render renderBlocks(block.children ?? [])}
						{/snippet}
					</Grid>
				{:else if Cmp === ArtworkGrid}
					<ArtworkGrid {...block.props} styles={block.styles} artworks={data.artworks} />
				{:else}
					<Cmp {...block.props} styles={block.styles} />
				{/if}
			{/if}
		{/each}
	{/snippet}

	{@render renderBlocks(data.page.content?.blocks ?? [])}
</main>

	{#if data.editable}
		<a class="lf-edit-fab" href={editorHref} aria-label={m.site_edit_page()}>
			<PenSquare size={18} />
			<span>{m.common_edit()}</span>
		</a>
	{/if}

<style>
	.published-root {
		min-height: 100vh;
		background: var(--site-bg, #ffffff);
		color: var(--site-text, #171717);
		font-family: var(--site-font-body, inherit);
	}

	.lf-edit-fab {
		position: fixed;
		right: 20px;
		bottom: 20px;
		z-index: 900;
		display: inline-flex;
		align-items: center;
		gap: 8px;
		padding: 11px 18px;
		background: #6366f1;
		color: #fff;
		text-decoration: none;
		font: 600 14px/1 ui-sans-serif, system-ui, sans-serif;
		border-radius: 12px;
		box-shadow: 0 8px 28px rgba(99, 102, 241, 0.4);
		transition: transform 150ms ease, background 150ms ease;
	}
	.lf-edit-fab:hover {
		background: #4f46e5;
		transform: translateY(-2px);
	}
</style>
