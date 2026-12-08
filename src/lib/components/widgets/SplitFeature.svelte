<!--
  LIGHTFRAME — SplitFeature widget
  Image et texte côte à côte, en décalé. Sur le site publié, l'image glisse
  légèrement dans son cadre au défilement (parallaxe), sauf si le visiteur
  réduit les animations. Une ligne vide sépare les paragraphes.
-->
<script lang="ts">
	import { renderableHref } from '#lib/utils/safe-href.js';
	import { blockStyle } from '#lib/utils/block-style.js';

	import { siteImages } from '#lib/utils/site-images.js';
	const sized = siteImages();

	let {
		label = '',
		title = 'Un titre fort.',
		content = '',
		image = '',
		imageAlt = '',
		caption = '',
		imagePosition = 'left',
		ctaText = '',
		ctaLink = '#',
		styles = {}
	}: {
		label?: string;
		title?: string;
		content?: string;
		image?: string;
		imageAlt?: string;
		caption?: string;
		imagePosition?: string;
		ctaText?: string;
		ctaLink?: string;
		styles?: Record<string, string>;
	} = $props();


	let inlineStyles = $derived(
		blockStyle(styles)
	);

	let paragraphs = $derived(
		String(content ?? '')
			.split(/\n{2,}|\n(?=•)/)
			.map((p) => p.trim())
			.filter(Boolean)
	);

	let isExternal = $derived(/^https?:\/\//.test(ctaLink ?? ''));

</script>

<section class="sf" class:is-right={imagePosition === 'right'} style={inlineStyles}>
	<figure class="sf-media">
		<div class="sf-frame" data-lf-parallax>
			{#if image}
				<img src={image} alt={imageAlt || title} loading="lazy" {...sized(image, '(max-width: 899px) 100vw, 58vw')} />
			{:else}
				<div class="sf-placeholder"></div>
			{/if}
		</div>
		{#if caption}
			<figcaption class="sf-caption" data-lf-text="caption">{caption}</figcaption>
		{/if}
	</figure>

	<div class="sf-body">
		{#if label}
			<p class="sf-label" data-lf-text="label">{label}</p>
		{/if}
		<h2 class="sf-title" data-lf-text="title">{title}</h2>
		{#each paragraphs as paragraph, i (i)}
			<p class="sf-text">{paragraph}</p>
		{/each}
		{#if ctaText}
			<a
				class="sf-cta"
				href={renderableHref(ctaLink)}
				target={isExternal ? '_blank' : undefined}
				rel={isExternal ? 'noopener noreferrer' : undefined}
			>
				<span data-lf-text="ctaText">{ctaText}</span>
				<span class="sf-arrow" aria-hidden="true">→</span>
			</a>
		{/if}
	</div>
</section>

<style>
	.sf {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: clamp(2.5rem, 6vw, 6rem);
		align-items: center;
		width: 100%;
		max-width: 1440px;
		margin: 0 auto;
		padding: clamp(4rem, 10vw, 8rem) clamp(1.25rem, 4vw, 3rem);
		color: var(--site-text, #111110);
	}

	.sf-media {
		margin: 0;
		min-width: 0;
	}

	.sf-frame {
		position: relative;
		aspect-ratio: 4 / 5;
		overflow: hidden;
		border-radius: var(--site-radius, 2px);
		background: var(--site-border, rgba(17, 17, 16, 0.08));
	}

	.sf-frame img {
		position: absolute;
		top: -8%;
		left: 0;
		width: 100%;
		height: 116%;
		object-fit: cover;
	}

	.sf-placeholder {
		position: absolute;
		inset: 0;
		background: linear-gradient(160deg, var(--site-bg, #f4f1ea), var(--site-border, #e7e2da));
	}

	.sf-caption {
		margin-top: 1rem;
		font-size: 0.75rem;
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: var(--site-muted, #6f6a62);
	}

	.sf-body {
		min-width: 0;
		max-width: 34rem;
	}

	.sf-label {
		margin: 0 0 1.5rem;
		font-size: 0.75rem;
		letter-spacing: 0.3em;
		text-transform: uppercase;
		color: var(--site-accent, #ff5a1f);
	}

	.sf-title {
		margin: 0 0 2rem;
		font-family: var(--site-font-heading, inherit);
		font-size: clamp(2.5rem, 5.5vw, 5rem);
		font-weight: 400;
		line-height: 0.95;
		letter-spacing: -0.035em;
		text-wrap: balance;
	}

	.sf-text {
		margin: 0 0 1.25rem;
		font-size: 1.0625rem;
		line-height: 1.75;
		color: color-mix(in srgb, var(--site-text, #111110) 78%, transparent);
		white-space: pre-line;
	}

	.sf-cta {
		display: inline-flex;
		align-items: center;
		gap: 0.75rem;
		margin-top: 1.5rem;
		padding: 0.95rem 1.75rem;
		border: 1px solid var(--site-text, #111110);
		border-radius: 999px;
		font-size: 0.8125rem;
		font-weight: 500;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--site-text, #111110);
		text-decoration: none;
		transition: all 0.25s ease-out;
	}

	.sf-cta:hover {
		background: var(--site-accent, #ff5a1f);
		border-color: var(--site-accent, #ff5a1f);
		color: #fff;
		transform: scale(1.02);
	}

	.sf-cta:focus-visible {
		outline: 2px solid var(--site-accent, #ff5a1f);
		outline-offset: 4px;
	}

	.sf-arrow {
		transition: transform 0.25s ease-out;
	}

	.sf-cta:hover .sf-arrow {
		transform: translateX(4px);
	}

	@media (min-width: 900px) {
		.sf {
			grid-template-columns: minmax(0, 7fr) minmax(0, 5fr);
		}

		.sf.is-right {
			grid-template-columns: minmax(0, 5fr) minmax(0, 7fr);
		}

		.sf.is-right .sf-media {
			order: 2;
		}

		.sf-body {
			padding-top: 6rem;
		}
	}
</style>
