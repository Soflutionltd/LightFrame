<!--
  LIGHTFRAME — Fiche d'un produit : images, prix, description, ajout au panier.
-->
<script lang="ts">
	import { localHref, publicText, siteLocale } from '#lib/content-i18n/public-text.js';
	import { addToCart } from '#lib/utils/cart-store.js';
	import { CART_PATH, MAX_QTY, formatMoney, vatIncluded, type PublicProduct } from '#lib/utils/shop.js';
	import { siteImages } from '#lib/utils/site-images.js';

	let { product, currency }: { product: PublicProduct; currency: string } = $props();
	const locale = siteLocale();
	const sized = siteImages();
	let lang = $derived(locale().lang);
	let shown = $state(0);
	let qty = $state(1);
	let added = $state(false);
	let maxQty = $derived(product.kind === 'digital' ? 1 : Math.min(MAX_QTY, product.stock ?? MAX_QTY));
	let soldOut = $derived(product.stock === 0);

	function add() {
		addToCart(product.id, Math.max(1, Math.min(maxQty, qty)));
		added = true;
	}
</script>

<article class="product">
	<div class="product-media">
		{#if product.images[shown]}
			<img class="product-main" src={product.images[shown]} alt={product.title} {...sized(product.images[shown], '(max-width: 768px) 100vw, 50vw')} />
		{/if}
		{#if product.images.length > 1}
			<div class="product-thumbs">
				{#each product.images as image, index (image + index)}
					<button type="button" class:active={index === shown} onclick={() => (shown = index)} aria-label={publicText(lang, 'view', { n: index + 1 })}>
						<img src={image} alt="" loading="lazy" />
					</button>
				{/each}
			</div>
		{/if}
	</div>
	<div class="product-info">
		<h1>{product.title}</h1>
		<p class="product-price">{formatMoney(product.priceCents, currency, lang)}</p>
		{#if product.vatBps > 0}
			<p class="product-vat">{publicText(lang, 'vatIncluded', { amount: formatMoney(vatIncluded(product.priceCents, product.vatBps), currency, lang) })}</p>
		{/if}
		{#if product.kind === 'digital'}<p class="product-kind">{publicText(lang, 'digitalProduct')}</p>{/if}
		{#if product.description}<p class="product-description">{product.description}</p>{/if}

		{#if soldOut}
			<p class="product-soldout">{publicText(lang, 'outOfStock')}</p>
		{:else}
			<div class="product-buy">
				{#if product.kind === 'physical'}
					<label class="product-qty">
						<span>{publicText(lang, 'quantity')}</span>
						<input type="number" min="1" max={maxQty} bind:value={qty} />
					</label>
				{/if}
				<button type="button" class="product-add" onclick={add}>{publicText(lang, 'addToCart')}</button>
			</div>
			{#if added}
				<p class="product-added" role="status">
					{publicText(lang, 'addedToCart')} · <a href={localHref(locale(), CART_PATH)}>{publicText(lang, 'viewCart')}</a>
				</p>
			{/if}
		{/if}
	</div>
</article>

<style>
	.product {
		display: grid;
		grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr);
		gap: 3rem;
		max-width: 1200px;
		margin: 0 auto;
		padding: 56px 24px 80px;
	}

	.product-main {
		width: 100%;
		/* L'attribut `height` de l'image ne doit pas fixer sa hauteur : elle suit la largeur. */
		height: auto;
		border-radius: var(--site-radius, 12px);
		background: color-mix(in srgb, currentColor 6%, transparent);
	}

	.product-thumbs {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-top: 0.75rem;
	}

	.product-thumbs button {
		width: 4.5rem;
		height: 4.5rem;
		padding: 0;
		border: 2px solid transparent;
		border-radius: 8px;
		overflow: hidden;
		background: none;
		cursor: pointer;
	}

	.product-thumbs button.active {
		border-color: currentColor;
	}

	.product-thumbs img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	h1 {
		margin: 0 0 0.75rem;
		font-size: clamp(1.75rem, 3.5vw, 2.5rem);
		font-weight: 700;
		letter-spacing: -0.02em;
	}

	.product-price {
		margin: 0;
		font-size: 1.5rem;
		font-weight: 600;
	}

	.product-vat,
	.product-kind {
		margin: 0.25rem 0 0;
		font-size: 0.875rem;
		color: var(--site-muted, #6b7280);
	}

	.product-description {
		margin: 1.5rem 0 0;
		line-height: 1.7;
		white-space: pre-line;
	}

	.product-buy {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: 0.75rem;
		margin-top: 2rem;
	}

	.product-qty {
		display: flex;
		flex-direction: column;
		gap: 0.375rem;
		font-size: 0.875rem;
		font-weight: 600;
	}

	.product-qty input {
		width: 5.5rem;
		min-height: 2.75rem;
		padding: 0.5rem 0.75rem;
		border: 1px solid color-mix(in srgb, currentColor 22%, transparent);
		border-radius: var(--site-radius, 10px);
		background: transparent;
		color: inherit;
		font: inherit;
	}

	.product-add {
		min-height: 2.75rem;
		padding: 0.75rem 1.5rem;
		border: 0;
		border-radius: var(--site-radius, 10px);
		background: var(--site-primary, #111827);
		color: var(--site-bg, #ffffff);
		font: inherit;
		font-weight: 600;
		cursor: pointer;
	}

	.product-add:focus-visible,
	.product-qty input:focus-visible {
		outline: 2px solid currentColor;
		outline-offset: 2px;
	}

	.product-added {
		margin: 1rem 0 0;
		font-size: 0.9375rem;
	}

	.product-added a {
		color: inherit;
		font-weight: 600;
	}

	.product-soldout {
		margin: 2rem 0 0;
		font-weight: 600;
	}

	@media (max-width: 800px) {
		.product {
			grid-template-columns: 1fr;
			gap: 2rem;
			padding-top: 32px;
		}
	}
</style>
