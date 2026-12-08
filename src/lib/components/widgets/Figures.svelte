<!--
  LIGHTFRAME — Figures widget
  Chiffres clés en très grand. Sur le site publié, les nombres situés sous la
  ligne de flottaison comptent jusqu'à leur valeur à l'entrée dans l'écran ;
  le HTML contient toujours la valeur finale (référencement, sans JavaScript).
-->
<script lang="ts">
	import { blockStyle } from '#lib/utils/block-style.js';
	import { siteLocale } from '#lib/content-i18n/public-text.js';

	const locale = siteLocale();

	type Figure = { value: string; label: string; prefix?: string; suffix?: string };

	let {
		title = '',
		items = [] as Figure[],
		styles = {}
	}: {
		title?: string;
		items?: Figure[];
		styles?: Record<string, string>;
	} = $props();

	const DEMO: Figure[] = [
		{ value: '12', label: 'Artistes représentés' },
		{ value: '8', label: 'Expositions' },
		{ value: '60', suffix: '+', label: 'Œuvres disponibles' }
	];


	let inlineStyles = $derived(
		blockStyle(styles)
	);

	let entries = $derived(Array.isArray(items) && items.length > 0 ? items : DEMO);

	const format = (n: number) => new Intl.NumberFormat(locale().lang).format(n);

	function numeric(value: string): number | null {
		const n = Number(String(value).replace(/\s/g, '').replace(',', '.'));
		return Number.isInteger(n) ? n : null;
	}
</script>

<section class="fg" style={inlineStyles} data-lf-motion="self" data-lf-figures={locale().lang}>
	{#if title}
		<p class="fg-title" data-lf-text="title">{title}</p>
	{/if}

	<dl class="fg-grid">
		{#each entries as entry, i (i)}
			{@const n = numeric(entry.value)}
			<div class="fg-item">
				<dt class="fg-label">{entry.label}</dt>
				<dd class="fg-value">
					{#if entry.prefix}<span class="fg-affix">{entry.prefix}</span>{/if}{#if n !== null}<span
							data-count={n}>{format(n)}</span
						>{:else}<span>{entry.value}</span>{/if}{#if entry.suffix}<span class="fg-affix">{entry.suffix}</span>{/if}
				</dd>
			</div>
		{/each}
	</dl>
</section>

<style>
	.fg {
		width: 100%;
		max-width: 1440px;
		margin: 0 auto;
		padding: clamp(4rem, 10vw, 8rem) clamp(1.25rem, 4vw, 3rem);
		color: var(--site-text, #111110);
	}

	.fg-title {
		margin: 0 0 clamp(2rem, 5vw, 4rem);
		font-size: 0.75rem;
		letter-spacing: 0.3em;
		text-transform: uppercase;
		color: var(--site-muted, #6f6a62);
	}

	.fg-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
		gap: 3rem clamp(1.5rem, 4vw, 4rem);
		margin: 0;
	}

	.fg-item {
		display: flex;
		flex-direction: column-reverse;
		gap: 1rem;
		min-width: 0;
		padding-top: 1.5rem;
		border-top: 1px solid var(--site-border, rgba(17, 17, 16, 0.14));
	}

	.fg-value {
		margin: 0;
		font-family: var(--site-font-heading, inherit);
		font-size: clamp(4rem, 10vw, 9rem);
		line-height: 0.85;
		letter-spacing: -0.05em;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}

	.fg-affix {
		color: var(--site-accent, #ff5a1f);
	}

	.fg-label {
		font-size: 0.8125rem;
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: var(--site-muted, #6f6a62);
	}
</style>
