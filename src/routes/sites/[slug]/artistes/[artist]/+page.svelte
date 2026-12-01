<!--
  LIGHTFRAME — Public single-artist page (gallery front-end)
-->
<script lang="ts">
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	let slug = $derived(data.site.slug);

	function price(a: { price?: number; currency?: string; status: string }): string {
		if (a.status === 'sold') return 'Vendue';
		if (a.price == null) return 'Sur demande';
		try {
			return new Intl.NumberFormat('fr-FR', {
				style: 'currency',
				currency: a.currency || 'EUR',
				maximumFractionDigits: 0
			}).format(a.price);
		} catch {
			return `${a.price}`;
		}
	}
</script>

<svelte:head>
	<title>{data.artist} — {data.site.name}</title>
	<meta name="description" content={`Œuvres de ${data.artist} chez ${data.site.name}`} />
</svelte:head>

<main class="gallery">
	<header class="gallery-head">
		<a href="/sites/{slug}/artistes" class="back">← Tous les artistes</a>
		<h1>{data.artist}</h1>
		<p>{data.artworks.length} œuvre{data.artworks.length > 1 ? 's' : ''}</p>
	</header>

	<div class="art-grid">
		{#each data.artworks as a (a.id)}
			<figure class="art">
				<span class="art-img" class:empty={!a.featured_image}>
					{#if a.featured_image}
						<img src={a.featured_image} alt={a.title} loading="lazy" />
					{/if}
					{#if a.status === 'sold'}
						<span class="sold-tag">Vendue</span>
					{/if}
				</span>
				<figcaption>
					<span class="art-title">{a.title}</span>
					<span class="art-sub">{[a.year, a.medium].filter(Boolean).join(' · ') || '—'}</span>
					{#if a.dimensions}<span class="art-dim">{a.dimensions}</span>{/if}
					<span class="art-price">{price(a)}</span>
				</figcaption>
			</figure>
		{/each}
	</div>
</main>

<style>
	.gallery {
		min-height: 100vh;
		background: #ffffff;
		color: #18181b;
		padding: 64px 24px 96px;
		max-width: 1200px;
		margin: 0 auto;
		font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
	}

	.back {
		display: inline-block;
		font-size: 14px;
		color: #71717a;
		text-decoration: none;
		margin-bottom: 24px;
	}

	.back:hover {
		color: #18181b;
	}

	.gallery-head h1 {
		font-size: 42px;
		font-weight: 700;
		letter-spacing: -0.03em;
		margin: 0 0 8px;
	}

	.gallery-head p {
		font-size: 16px;
		color: #71717a;
		margin: 0 0 48px;
	}

	.art-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
		gap: 36px 28px;
	}

	.art {
		margin: 0;
	}

	.art-img {
		position: relative;
		display: block;
		aspect-ratio: 1 / 1;
		background: #f4f4f5;
		border-radius: 4px;
		overflow: hidden;
		margin-bottom: 14px;
	}

	.art-img img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.sold-tag {
		position: absolute;
		top: 10px;
		left: 10px;
		background: #18181b;
		color: #fff;
		font-size: 11px;
		font-weight: 600;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		padding: 4px 9px;
		border-radius: 3px;
	}

	figcaption {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.art-title {
		font-size: 16px;
		font-weight: 600;
		font-style: italic;
	}

	.art-sub,
	.art-dim {
		font-size: 13px;
		color: #71717a;
	}

	.art-price {
		font-size: 14px;
		font-weight: 600;
		margin-top: 6px;
	}
</style>
