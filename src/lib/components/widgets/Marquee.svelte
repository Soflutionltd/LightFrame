<!--
  LIGHTFRAME — Marquee widget
  Bandeau en défilement continu : mots en très grand (un sur deux en contour)
  ou logos. Le défilement s'arrête pour les visiteurs qui réduisent les
  animations ; le bandeau devient alors défilable à la main.
-->
<script lang="ts">
	import { renderableHref } from '#lib/utils/safe-href.js';
	import { blockStyle } from '#lib/utils/block-style.js';

	type MarqueeEntry = string | { text?: string; image?: string; alt?: string; href?: string };

	let {
		items = [] as MarqueeEntry[],
		variant = 'text',
		speed = 40,
		direction = 'left',
		styles = {}
	}: {
		items?: MarqueeEntry[];
		variant?: string;
		/** Durée d'un tour complet, en secondes. */
		speed?: number;
		direction?: string;
		styles?: Record<string, string>;
	} = $props();


	let inlineStyles = $derived(
		blockStyle(styles)
	);

	let entries = $derived(
		(Array.isArray(items) ? items : [])
			.map((it: MarqueeEntry) => (typeof it === 'string' ? { text: it } : it))
			.filter((it: { text?: string; image?: string }) => Boolean(it.text || it.image))
	);

	/** Chaque moitié de piste doit couvrir l'écran : on répète les entrées si elles sont peu nombreuses. */
	let group = $derived.by(() => {
		if (entries.length === 0) return [];
		const repeat = Math.max(1, Math.ceil(8 / entries.length));
		return Array.from({ length: repeat }, () => entries).flat();
	});

	let isLogos = $derived(variant === 'logos');

</script>

{#if group.length}
	<section class="mq" class:is-logos={isLogos} style={inlineStyles} data-lf-motion="self">
		<div
			class="mq-track"
			class:is-reverse={direction === 'right'}
			style:--mq-duration="{Math.max(8, Number(speed) || 40)}s"
			data-lf-marquee
		>
			{#each [0, 1] as copy (copy)}
				<ul class="mq-group" aria-hidden={copy === 1 ? 'true' : undefined}>
					{#each group as entry, i (i)}
						<li class="mq-item" class:is-outline={!isLogos && i % 2 === 1}>
							{#if entry.href}
								<a
									href={renderableHref(entry.href)}
									target={/^https?:\/\//.test(entry.href) ? '_blank' : undefined}
									rel={/^https?:\/\//.test(entry.href) ? 'noopener noreferrer' : undefined}
									tabindex={copy === 1 ? -1 : undefined}
								>
									{#if entry.image}
										<img src={entry.image} alt={copy === 1 ? '' : entry.alt ?? entry.text ?? ''} loading="lazy" />
									{:else}
										{entry.text}
									{/if}
								</a>
							{:else if entry.image}
								<img src={entry.image} alt={copy === 1 ? '' : entry.alt ?? entry.text ?? ''} loading="lazy" />
							{:else}
								{entry.text}
							{/if}
						</li>
						{#if !isLogos}
							<li class="mq-sep" aria-hidden="true"></li>
						{/if}
					{/each}
				</ul>
			{/each}
		</div>
	</section>
{/if}

<style>
	.mq {
		width: 100%;
		overflow: hidden;
		padding: clamp(2rem, 5vw, 4rem) 0;
		color: var(--site-text, #111110);
		border-top: 1px solid var(--site-border, rgba(17, 17, 16, 0.1));
		border-bottom: 1px solid var(--site-border, rgba(17, 17, 16, 0.1));
	}

	.mq-track {
		display: flex;
		width: max-content;
	}

	/* Deux copies de la liste : la piste avance d'une moitié, puis recommence sans à-coup. */
	@media (prefers-reduced-motion: no-preference) {
		.mq-track {
			animation: mq-scroll var(--mq-duration, 40s) linear infinite;
		}

		.mq-track.is-reverse {
			animation-direction: reverse;
		}
	}

	@keyframes mq-scroll {
		to {
			transform: translateX(-50%);
		}
	}

	.mq-group {
		display: flex;
		flex-shrink: 0;
		align-items: center;
		gap: clamp(1.5rem, 3vw, 3rem);
		min-width: 100vw;
		margin: 0;
		padding: 0 clamp(0.75rem, 1.5vw, 1.5rem);
		list-style: none;
	}

	.mq-item {
		flex-shrink: 0;
		font-family: var(--site-font-heading, inherit);
		font-size: clamp(3rem, 9vw, 8rem);
		line-height: 1;
		letter-spacing: -0.035em;
		white-space: nowrap;
	}

	.mq-item.is-outline {
		color: transparent;
		-webkit-text-stroke: 1.5px var(--site-text, #111110);
		font-style: italic;
	}

	.mq-item a {
		color: inherit;
		text-decoration: none;
		transition: all 0.2s ease-out;
	}

	.mq-item a:hover {
		color: var(--site-accent, #ff5a1f);
	}

	.mq-sep {
		flex-shrink: 0;
		width: clamp(0.75rem, 1.4vw, 1.25rem);
		aspect-ratio: 1;
		border-radius: 999px;
		background: var(--site-accent, #ff5a1f);
	}

	.is-logos .mq-group {
		gap: clamp(3rem, 7vw, 6rem);
	}

	.is-logos img {
		display: block;
		height: clamp(28px, 4vw, 44px);
		width: auto;
		max-width: 180px;
		object-fit: contain;
		mix-blend-mode: multiply;
		filter: grayscale(1);
		opacity: 0.7;
		transition: all 0.3s ease-out;
	}

	.is-logos .mq-item:hover img {
		filter: none;
		opacity: 1;
	}

	@media (prefers-reduced-motion: reduce) {
		.mq {
			overflow-x: auto;
			scrollbar-width: none;
		}

		.mq::-webkit-scrollbar {
			display: none;
		}
	}
</style>
