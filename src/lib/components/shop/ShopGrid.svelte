<!--
  LIGHTFRAME — Liste des produits de la boutique.
-->
<script lang="ts">
	import { localHref, publicText, siteLocale } from '#lib/content-i18n/public-text.js';
	import { formatMoney, productPath, type PublicProduct } from '#lib/utils/shop.js';
	import { siteImages } from '#lib/utils/site-images.js';

	let { products, currency }: { products: PublicProduct[]; currency: string } = $props();
	const locale = siteLocale();
	const image = siteImages();
	let lang = $derived(locale().lang);
</script>

<section class="shop">
	<h1 class="shop-title">{publicText(lang, 'shop')}</h1>
	{#if products.length === 0}
		<p class="shop-empty">{publicText(lang, 'shopEmpty')}</p>
	{:else}
		<ul class="shop-grid">
			{#each products as product (product.id)}
				<li>
					<a class="shop-card" href={localHref(locale(), productPath(product.slug))}>
						<div class="shop-media">
							{#if product.images[0]}<img src={product.images[0]} alt="" loading="lazy" {...image(product.images[0], '(max-width: 640px) 50vw, 25vw')} />{/if}
						</div>
						<span class="shop-name">{product.title}</span>
						<span class="shop-price">
							{formatMoney(product.priceCents, currency, lang)}
							{#if product.stock === 0}<span class="shop-badge">{publicText(lang, 'outOfStock')}</span>{/if}
							{#if product.kind === 'digital'}<span class="shop-badge">{publicText(lang, 'digitalProduct')}</span>{/if}
						</span>
					</a>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.shop {
		max-width: 1200px;
		margin: 0 auto;
		padding: 56px 24px 80px;
	}

	.shop-title {
		margin: 0 0 2rem;
		font-size: clamp(2rem, 4vw, 2.75rem);
		font-weight: 700;
		letter-spacing: -0.02em;
	}

	.shop-empty {
		color: var(--site-muted, #6b7280);
	}

	.shop-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 15rem), 1fr));
		gap: 2rem 1.5rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.shop-card {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		color: inherit;
		text-decoration: none;
	}

	.shop-media {
		aspect-ratio: 4 / 5;
		overflow: hidden;
		border-radius: var(--site-radius, 12px);
		background: color-mix(in srgb, currentColor 6%, transparent);
	}

	.shop-media img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		transition: transform 300ms ease;
	}

	.shop-card:hover .shop-media img {
		transform: scale(1.03);
	}

	.shop-card:focus-visible {
		outline: 2px solid currentColor;
		outline-offset: 4px;
	}

	.shop-name {
		font-weight: 600;
	}

	.shop-price {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
		color: var(--site-muted, #4b5563);
	}

	.shop-badge {
		padding: 0.125rem 0.5rem;
		border-radius: 999px;
		background: color-mix(in srgb, currentColor 10%, transparent);
		font-size: 0.75rem;
		font-weight: 600;
	}

	@media (prefers-reduced-motion: reduce) {
		.shop-media img {
			transition: none;
		}
	}
</style>
