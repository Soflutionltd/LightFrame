<!--
  LIGHTFRAME — ArtistIndex widget
  Index des artistes en très grand. Au survol d'un nom, une œuvre de l'artiste
  suit le curseur (souris uniquement) ; sur écran tactile, une vignette est
  affichée dans la ligne. Sans image fournie, la première œuvre publiée de
  l'artiste est utilisée.
-->
<script lang="ts">
	import { renderableHref } from '#lib/utils/safe-href.js';
	import { blockStyle } from '#lib/utils/block-style.js';
	import { slugify } from '#lib/utils/slug.js';

	import { siteImages } from '#lib/utils/site-images.js';
	const image = siteImages();

	type ArtistEntry = { name: string; href?: string; meta?: string; image?: string };
	type ArtworkLike = { artist?: string; image?: string };

	let {
		title = 'Artistes',
		items = [] as ArtistEntry[],
		artworks = [] as ArtworkLike[],
		styles = {}
	}: {
		title?: string;
		items?: ArtistEntry[];
		artworks?: ArtworkLike[];
		styles?: Record<string, string>;
	} = $props();

	const DEMO: ArtistEntry[] = [
		{ name: "Nom de l'artiste", meta: 'Peinture' },
		{ name: "Nom de l'artiste", meta: 'Sculpture' },
		{ name: "Nom de l'artiste", meta: 'Photographie' }
	];

	let inlineStyles = $derived(
		blockStyle(styles)
	);

	let rows = $derived.by(() => {
		const list: ArtistEntry[] = Array.isArray(items) && items.length > 0 ? items : DEMO;
		const works: ArtworkLike[] = Array.isArray(artworks) ? artworks : [];
		return list.map((entry) => {
			if (entry.image) return entry;
			const key = slugify(entry.name ?? '');
			const work = works.find((w) => w.image && slugify(w.artist ?? '') === key);
			return { ...entry, image: work?.image };
		});
	});

	function pad(n: number): string {
		return String(n).padStart(2, '0');
	}
</script>

<!-- Le suivi du curseur et l'image active sont pilotés par le script du site (`data-lf-artist-index`). -->
<section class="ai" style={inlineStyles} data-lf-motion="self" data-lf-artist-index>
	{#if title}
		<p class="ai-title" data-lf-text="title">{title}</p>
	{/if}

	<ul class="ai-list">
		{#each rows as row, i (i)}
			<li class="ai-row">
				<svelte:element
					this={row.href ? 'a' : 'div'}
					href={row.href ? renderableHref(row.href) : undefined}
					class="ai-link"
					data-ai-index={i}
				>
					<span class="ai-index">{pad(i + 1)}</span>
					<span class="ai-name">{row.name}</span>
					{#if row.meta}
						<span class="ai-meta">{row.meta}</span>
					{/if}
					{#if row.image}
						<img class="ai-thumb" src={row.image} alt="" loading="lazy" {...image(row.image, '80px')} />
					{/if}
				</svelte:element>
			</li>
		{/each}
	</ul>

	<div class="ai-preview" data-ai-preview aria-hidden="true">
		{#each rows as row, i (i)}
			{#if row.image}
				<img src={row.image} alt="" loading="lazy" data-ai-image={i} {...image(row.image, '425px')} />
			{/if}
		{/each}
	</div>
</section>

<style>
	.ai {
		position: relative;
		width: 100%;
		max-width: 1440px;
		margin: 0 auto;
		padding: clamp(4rem, 10vw, 8rem) clamp(1.25rem, 4vw, 3rem);
		color: var(--site-text, #111110);
	}

	.ai-title {
		margin: 0 0 clamp(2rem, 5vw, 4rem);
		font-size: 0.75rem;
		letter-spacing: 0.3em;
		text-transform: uppercase;
		color: var(--site-muted, #6f6a62);
	}

	.ai-list {
		margin: 0;
		padding: 0;
		list-style: none;
		border-bottom: 1px solid var(--site-border, rgba(17, 17, 16, 0.12));
	}

	.ai-row {
		border-top: 1px solid var(--site-border, rgba(17, 17, 16, 0.12));
		transition: opacity 0.35s ease-out;
	}

	.ai-list:hover .ai-row:not(:hover) {
		opacity: 0.3;
	}

	.ai-link {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: baseline;
		gap: 0.25rem clamp(1rem, 3vw, 2.5rem);
		padding: clamp(1rem, 2.2vw, 1.75rem) 0;
		color: inherit;
		text-decoration: none;
	}

	.ai-link:focus-visible {
		outline: 2px solid var(--site-accent, #ff5a1f);
		outline-offset: 4px;
	}

	.ai-index {
		font-size: 0.75rem;
		letter-spacing: 0.16em;
		color: var(--site-accent, #ff5a1f);
	}

	.ai-name {
		min-width: 0;
		font-family: var(--site-font-heading, inherit);
		font-size: clamp(2.25rem, 7.5vw, 7.5rem);
		line-height: 0.95;
		letter-spacing: -0.035em;
		overflow-wrap: anywhere;
		transition: all 0.5s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.ai-link:hover .ai-name,
	.ai-link:focus-visible .ai-name {
		color: var(--site-accent, #ff5a1f);
		font-style: italic;
		transform: translateX(clamp(0.5rem, 2vw, 1.75rem));
	}

	.ai-meta {
		grid-column: 2;
		font-size: 0.8125rem;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--site-muted, #6f6a62);
	}

	.ai-thumb {
		display: none;
	}

	.ai-preview {
		position: fixed;
		top: 0;
		left: 0;
		z-index: 40;
		width: clamp(220px, 22vw, 340px);
		aspect-ratio: 4 / 5;
		overflow: hidden;
		pointer-events: none;
		opacity: 0;
		visibility: hidden;
		scale: 0.85;
		transition:
			opacity 0.3s cubic-bezier(0.215, 0.61, 0.355, 1),
			scale 0.3s cubic-bezier(0.215, 0.61, 0.355, 1),
			visibility 0s 0.3s;
		border-radius: var(--site-radius, 2px);
		box-shadow:
			0 1px 2px rgba(0, 0, 0, 0.05),
			0 12px 32px rgba(0, 0, 0, 0.12),
			0 32px 80px rgba(0, 0, 0, 0.12);
	}

	.ai-preview img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
		opacity: 0;
		transform: scale(1.08);
		transition: all 0.5s cubic-bezier(0.22, 1, 0.36, 1);
	}

	/* Carte affichée : classes posées par le script du site pendant le survol d'un nom. */
	.ai-preview:global(.is-visible) {
		opacity: 1;
		visibility: visible;
		scale: 1;
		transition:
			opacity 0.45s cubic-bezier(0.215, 0.61, 0.355, 1),
			scale 0.45s cubic-bezier(0.34, 1.4, 0.64, 1),
			visibility 0s;
	}

	.ai-preview img:global(.is-active) {
		opacity: 1;
		transform: scale(1);
	}

	@media (min-width: 768px) {
		.ai-meta {
			grid-column: auto;
			text-align: right;
		}
	}

	@media (hover: none), (pointer: coarse) {
		.ai-preview {
			display: none;
		}

		.ai-link {
			grid-template-columns: auto minmax(0, 1fr) 64px;
		}

		.ai-thumb {
			display: block;
			grid-row: 1 / span 2;
			grid-column: 3;
			width: 64px;
			/* L'attribut `height` de l'image ne doit pas fixer sa hauteur : le rapport 4/5 décide. */
			height: auto;
			aspect-ratio: 4 / 5;
			object-fit: cover;
			border-radius: var(--site-radius, 2px);
		}

		.ai-meta {
			grid-column: 2;
			text-align: left;
		}
	}
</style>
