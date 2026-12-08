<!--
  LIGHTFRAME — PressWall widget
  Mur de presse : logos en niveaux de gris qui reprennent leurs couleurs au
  survol, nom du titre et date, extrait facultatif. Chaque tuile peut pointer
  vers l'article (nouvel onglet).
-->
<script lang="ts">
	import { renderableHref } from '#lib/utils/safe-href.js';
	import { blockStyle } from '#lib/utils/block-style.js';
	type PressEntry = { name: string; logo?: string; href?: string; excerpt?: string; date?: string };

	let {
		title = 'Presse',
		columns = 4,
		items = [] as PressEntry[],
		styles = {}
	}: {
		title?: string;
		columns?: number;
		items?: PressEntry[];
		styles?: Record<string, string>;
	} = $props();

	const DEMO: PressEntry[] = [
		{ name: 'Titre de presse', date: '2025' },
		{ name: 'Titre de presse', date: '2025' },
		{ name: 'Titre de presse', date: '2024' },
		{ name: 'Titre de presse', date: '2024' }
	];

	let inlineStyles = $derived(
		blockStyle(styles)
	);

	let entries = $derived(Array.isArray(items) && items.length > 0 ? items : DEMO);
	let safeColumns = $derived(Math.max(2, Math.min(Number(columns) || 4, 6)));
</script>

<section class="pw" style="{inlineStyles}; --pw-cols: {safeColumns};">
	{#if title}
		<h2 class="pw-title" data-lf-text="title">{title}</h2>
	{/if}

	<ul class="pw-grid">
		{#each entries as entry, i (i)}
			<li class="pw-cell">
				<svelte:element
					this={entry.href ? 'a' : 'div'}
					class="pw-tile"
					href={entry.href ? renderableHref(entry.href) : undefined}
					target={entry.href ? '_blank' : undefined}
					rel={entry.href ? 'noopener noreferrer' : undefined}
				>
					<div class="pw-logo">
						{#if entry.logo}
							<img src={entry.logo} alt={entry.name} loading="lazy" />
						{:else}
							<span class="pw-wordmark">{entry.name}</span>
						{/if}
					</div>
					{#if entry.excerpt}
						<p class="pw-excerpt">« {entry.excerpt} »</p>
					{/if}
					<p class="pw-meta">
						<span>{entry.name}</span>
						{#if entry.date}<span>{entry.date}</span>{/if}
					</p>
				</svelte:element>
			</li>
		{/each}
	</ul>
</section>

<style>
	.pw {
		width: 100%;
		max-width: 1440px;
		margin: 0 auto;
		padding: clamp(4rem, 10vw, 8rem) clamp(1.25rem, 4vw, 3rem);
		color: var(--site-text, #111110);
	}

	.pw-title {
		margin: 0 0 clamp(2.5rem, 5vw, 4rem);
		font-family: var(--site-font-heading, inherit);
		font-size: clamp(3rem, 9vw, 8.5rem);
		font-weight: 400;
		line-height: 0.9;
		letter-spacing: -0.04em;
	}

	.pw-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		margin: 0;
		padding: 0;
		list-style: none;
		border-top: 1px solid var(--site-border, rgba(17, 17, 16, 0.12));
		border-left: 1px solid var(--site-border, rgba(17, 17, 16, 0.12));
	}

	.pw-cell {
		min-width: 0;
		border-right: 1px solid var(--site-border, rgba(17, 17, 16, 0.12));
		border-bottom: 1px solid var(--site-border, rgba(17, 17, 16, 0.12));
	}

	.pw-tile {
		display: grid;
		grid-template-rows: 1fr auto auto;
		gap: 1rem;
		height: 100%;
		min-height: clamp(180px, 20vw, 260px);
		padding: clamp(1.25rem, 2.5vw, 2rem);
		color: inherit;
		text-decoration: none;
		transition: all 0.3s ease-out;
	}

	a.pw-tile:hover {
		background: color-mix(in srgb, var(--site-accent, #ff5a1f) 6%, var(--site-bg, #f4f1ea));
	}

	a.pw-tile:focus-visible {
		outline: 2px solid var(--site-accent, #ff5a1f);
		outline-offset: -3px;
	}

	.pw-logo {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 80px;
	}

	.pw-logo img {
		max-width: 70%;
		max-height: 64px;
		object-fit: contain;
		mix-blend-mode: multiply;
		filter: grayscale(1);
		opacity: 0.75;
		transition: all 0.4s ease-out;
	}

	.pw-tile:hover .pw-logo img {
		filter: none;
		opacity: 1;
		transform: scale(1.04);
	}

	.pw-wordmark {
		font-family: var(--site-font-heading, inherit);
		font-size: clamp(1.5rem, 2.4vw, 2.25rem);
		line-height: 1;
		letter-spacing: -0.02em;
		text-align: center;
	}

	.pw-excerpt {
		margin: 0;
		font-family: var(--site-font-heading, inherit);
		font-size: 1.125rem;
		font-style: italic;
		line-height: 1.4;
		display: -webkit-box;
		-webkit-line-clamp: 4;
		line-clamp: 4;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	.pw-meta {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
		margin: 0;
		font-size: 0.6875rem;
		letter-spacing: 0.16em;
		text-transform: uppercase;
		color: var(--site-muted, #6f6a62);
	}

	.pw-meta span:first-child {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	@media (min-width: 1024px) {
		.pw-grid {
			grid-template-columns: repeat(var(--pw-cols, 4), minmax(0, 1fr));
		}
	}
</style>
