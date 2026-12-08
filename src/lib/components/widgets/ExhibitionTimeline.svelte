<!--
  LIGHTFRAME — ExhibitionTimeline widget
  Une exposition par panneau : année géante en contour, titre, lieu, artistes
  et photos. Sur le site publié (écran ≥ 900 px, animations autorisées), la
  frise est épinglée et défile horizontalement au rythme du défilement vertical.
  Ailleurs (mobile, éditeur, animations réduites) : défilement horizontal natif.
-->
<script lang="ts">
	import { blockStyle } from '#lib/utils/block-style.js';
	import { publicText, siteLocale } from '#lib/content-i18n/public-text.js';
	import { siteImages } from '#lib/utils/site-images.js';
	const image = siteImages();

	const locale = siteLocale();

	type Exhibition = {
		year: string;
		title: string;
		place?: string;
		dates?: string;
		artists?: string;
		images?: string[];
	};

	let {
		title = 'Expositions',
		intro = '',
		items = [] as Exhibition[],
		styles = {}
	}: {
		title?: string;
		intro?: string;
		items?: Exhibition[];
		styles?: Record<string, string>;
	} = $props();

	const DEMO: Exhibition[] = [
		{ year: '2025', title: "Titre de l'exposition", place: 'Lieu', artists: 'Artistes exposés', images: [] },
		{ year: '2024', title: "Titre de l'exposition", place: 'Lieu', artists: 'Artistes exposés', images: [] }
	];

	let inlineStyles = $derived(
		blockStyle(styles)
	);

	let panels = $derived(Array.isArray(items) && items.length > 0 ? items : DEMO);
</script>

<section class="et" style={inlineStyles} data-lf-motion="self">
	<div class="et-head">
		{#if title}
			<h2 class="et-title" data-lf-text="title">{title}</h2>
		{/if}
		{#if intro}
			<p class="et-intro" data-lf-text="intro">{intro}</p>
		{/if}
	</div>

	<!-- Épinglage et défilement horizontal pilotés par le script du site (`data-lf-timeline`), sur le site publié. -->
	<div class="et-viewport" data-lf-timeline>
		<div class="et-track" data-lf-timeline-track>
			{#each panels as item, i (i)}
				{@const photos = (item.images ?? []).filter(Boolean).slice(0, 5)}
				<article class="et-panel">
					<p class="et-year" aria-hidden="true">{item.year}</p>
					<div class="et-info">
						<p class="et-kicker">
							<span>{item.year}</span>
							{#if item.place}<span>{item.place}</span>{/if}
							{#if item.dates}<span>{item.dates}</span>{/if}
						</p>
						<h3 class="et-name">{item.title}</h3>
						{#if item.artists}
							<p class="et-artists">{item.artists}</p>
						{/if}
					</div>
					{#if photos.length}
						<div class="et-photos" data-count={photos.length}>
							{#each photos as src, p (p)}
								<figure class="et-photo">
									<img {src} alt={`${item.title}, ${item.year}, ${publicText(locale().lang, 'view', { n: p + 1 })}`} loading="lazy" {...image(src, '(max-width: 640px) 50vw, 33vw')} />
								</figure>
							{/each}
						</div>
					{/if}
				</article>
			{/each}
		</div>
		<div class="et-progress" aria-hidden="true"><span data-lf-timeline-progress></span></div>
	</div>
</section>

<style>
	.et {
		width: 100%;
		color: var(--site-text, #111110);
		overflow: clip;
	}

	.et-head {
		display: grid;
		gap: 1.5rem;
		max-width: 1440px;
		margin: 0 auto;
		padding: clamp(4rem, 10vw, 8rem) clamp(1.25rem, 4vw, 3rem) clamp(2rem, 4vw, 3rem);
	}

	.et-title {
		margin: 0;
		font-family: var(--site-font-heading, inherit);
		font-size: clamp(3rem, 9vw, 8.5rem);
		font-weight: 400;
		line-height: 0.9;
		letter-spacing: -0.04em;
	}

	.et-intro {
		max-width: 36rem;
		margin: 0;
		font-size: 1.125rem;
		line-height: 1.7;
		color: var(--site-muted, #6f6a62);
		text-wrap: balance;
	}

	.et-viewport {
		position: relative;
		overflow-x: auto;
		scroll-snap-type: x mandatory;
		scroll-padding-inline: clamp(1.25rem, 4vw, 3rem);
		scrollbar-width: thin;
		scrollbar-color: var(--site-accent, #ff5a1f) transparent;
	}

	.et-viewport:global(.is-pinned) {
		position: sticky;
		top: 0;
		display: flex;
		align-items: center;
		height: 100svh;
		overflow: hidden;
		scroll-snap-type: none;
	}

	.et-track {
		display: flex;
		gap: clamp(1.5rem, 4vw, 4rem);
		width: max-content;
		padding: 0 clamp(1.25rem, 4vw, 3rem) 3rem;
	}

	/* Épinglé : tout le panneau tient dans l'écran, sous l'en-tête fixe du site. */
	.et-viewport:global(.is-pinned) {
		box-sizing: border-box;
		padding-top: 76px;
	}

	:global(.is-pinned) .et-track {
		padding-bottom: 0;
	}

	:global(.is-pinned) .et-year {
		font-size: min(clamp(5rem, 16vw, 15rem), 22svh);
	}

	:global(.is-pinned) .et-photos {
		grid-auto-rows: min(clamp(90px, 13vw, 190px), 19svh);
	}

	:global(.is-pinned) .et-photos[data-count='1'],
	:global(.is-pinned) .et-photos[data-count='2'] {
		grid-auto-rows: min(clamp(180px, 26vw, 380px), 40svh);
	}

	.et-panel {
		position: relative;
		display: grid;
		grid-template-rows: auto auto 1fr;
		gap: 1.5rem;
		width: min(86vw, 1100px);
		padding-top: clamp(1.5rem, 3vw, 2.5rem);
		border-top: 1px solid var(--site-border, rgba(17, 17, 16, 0.14));
		scroll-snap-align: start;
	}

	.et-year {
		margin: 0;
		font-family: var(--site-font-heading, inherit);
		font-size: clamp(5rem, 16vw, 15rem);
		line-height: 0.8;
		letter-spacing: -0.05em;
		color: transparent;
		-webkit-text-stroke: 1.5px var(--site-text, #111110);
	}

	.et-kicker {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 1.25rem;
		margin: 0 0 0.75rem;
		font-size: 0.75rem;
		letter-spacing: 0.16em;
		text-transform: uppercase;
		color: var(--site-muted, #6f6a62);
	}

	.et-kicker span:first-child {
		color: var(--site-accent, #ff5a1f);
	}

	.et-name {
		margin: 0;
		font-family: var(--site-font-heading, inherit);
		font-size: clamp(1.75rem, 3.5vw, 3rem);
		font-weight: 400;
		line-height: 1.05;
		letter-spacing: -0.025em;
	}

	.et-artists {
		max-width: 40rem;
		margin: 0.75rem 0 0;
		font-size: 1rem;
		line-height: 1.6;
		color: var(--site-muted, #6f6a62);
	}

	.et-photos {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		grid-auto-rows: clamp(90px, 13vw, 190px);
		gap: 0.75rem;
	}

	.et-photos[data-count='1'] {
		grid-template-columns: minmax(0, 1fr);
		grid-auto-rows: clamp(180px, 26vw, 380px);
	}

	.et-photos[data-count='2'] {
		grid-template-columns: repeat(2, minmax(0, 1fr));
		grid-auto-rows: clamp(180px, 26vw, 380px);
	}

	.et-photos:not([data-count='1']):not([data-count='2']) .et-photo:first-child {
		grid-row: span 2;
	}

	.et-photo {
		margin: 0;
		overflow: hidden;
		border-radius: var(--site-radius, 2px);
		background: var(--site-border, rgba(17, 17, 16, 0.08));
	}

	.et-photo img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
		transition: transform 0.7s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.et-photo:hover img {
		transform: scale(1.04);
	}

	.et-progress {
		display: none;
	}

	:global(.is-pinned) .et-progress {
		display: block;
		position: absolute;
		left: clamp(1.25rem, 4vw, 3rem);
		right: clamp(1.25rem, 4vw, 3rem);
		bottom: 2rem;
		height: 1px;
		background: var(--site-border, rgba(17, 17, 16, 0.14));
	}

	.et-progress span {
		display: block;
		height: 100%;
		background: var(--site-accent, #ff5a1f);
		transform: scaleX(0);
		transform-origin: left;
	}

	@media (min-width: 900px) {
		.et-panel {
			grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
			grid-template-rows: auto 1fr;
			column-gap: clamp(2rem, 4vw, 4rem);
			width: min(80vw, 1200px);
		}

		.et-year {
			grid-column: 1 / -1;
		}

		.et-panel:not(:has(.et-photos)) {
			grid-template-columns: minmax(0, 1fr);
			width: min(56vw, 760px);
		}

		.et-info {
			align-self: start;
		}
	}
</style>
