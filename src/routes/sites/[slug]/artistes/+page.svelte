<!--
  LIGHTFRAME — Public artists index (gallery front-end)
-->
<script lang="ts">
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	let slug = $derived(data.site.slug);
</script>

<svelte:head>
	<title>Artistes — {data.site.name}</title>
	<meta name="description" content={`Les artistes de ${data.site.name}`} />
</svelte:head>

<main class="gallery">
	<header class="gallery-head">
		<a href="/sites/{slug}" class="back">← {data.site.name}</a>
		<h1>Artistes</h1>
		<p>Découvrez les artistes représentés par la galerie.</p>
	</header>

	{#if data.artists.length === 0}
		<p class="empty">Aucun artiste pour le moment.</p>
	{:else}
		<div class="artist-grid">
			{#each data.artists as artist (artist.name)}
				<a href="/sites/{slug}/artistes/{encodeURIComponent(artist.name)}" class="artist-card">
					<span class="artist-cover" class:empty={!artist.cover}>
						{#if artist.cover}
							<img src={artist.cover} alt={artist.name} loading="lazy" />
						{/if}
					</span>
					<span class="artist-meta">
						<span class="artist-name">{artist.name}</span>
						<span class="artist-count">{artist.count} œuvre{artist.count > 1 ? 's' : ''}</span>
					</span>
				</a>
			{/each}
		</div>
	{/if}
</main>

<style>
	.gallery {
		min-height: 100vh;
		background: #ffffff;
		color: #18181b;
		padding: 64px 24px 96px;
		max-width: 1100px;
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
		font-size: 17px;
		color: #71717a;
		margin: 0 0 48px;
	}

	.artist-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
		gap: 28px;
	}

	.artist-card {
		text-decoration: none;
		color: inherit;
	}

	.artist-cover {
		display: block;
		aspect-ratio: 3 / 4;
		border-radius: 6px;
		overflow: hidden;
		background: #f4f4f5;
		margin-bottom: 14px;
	}

	.artist-cover img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		transition: transform 0.4s ease;
	}

	.artist-card:hover .artist-cover img {
		transform: scale(1.04);
	}

	.artist-name {
		display: block;
		font-size: 18px;
		font-weight: 600;
	}

	.artist-count {
		display: block;
		font-size: 14px;
		color: #71717a;
		margin-top: 2px;
	}

	.empty {
		color: #71717a;
		font-size: 16px;
	}
</style>
