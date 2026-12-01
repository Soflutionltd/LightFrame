<!--
  LIGHTFRAME — Panier : lignes relues sur le serveur (prix, stock), totaux, paiement.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { localHref, publicText, siteLocale } from '#lib/content-i18n/public-text.js';
	import { readCart, writeCart } from '#lib/utils/cart-store.js';
	import { MAX_QTY, SHOP_PATH, formatMoney, productPath, type CartLine } from '#lib/utils/shop.js';

	interface QuoteLine {
		productId: string;
		slug: string;
		title: string;
		kind: 'physical' | 'digital';
		unitCents: number;
		qty: number;
		image: string;
		maxQty: number;
	}
	interface Quote {
		lines: QuoteLine[];
		totals: { subtotalCents: number; shippingCents: number; vatCents: number; totalCents: number };
		currency: string;
		providers: { stripe: boolean; paypal: boolean };
		removed: number;
	}

	const locale = siteLocale();
	let lang = $derived(locale().lang);
	let cart = $state<CartLine[]>([]);
	let quote = $state.raw<Quote | null>(null);
	let loading = $state(true);
	let email = $state('');
	let paying = $state<'stripe' | 'paypal' | null>(null);
	let error = $state('');

	async function refresh() {
		loading = true;
		const res = await fetch('/api/shop/quote', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cart }) }).catch(() => null);
		quote = res?.ok ? ((await res.json()) as Quote) : null;
		if (quote) {
			// Produits retirés de la vente : sortis du panier.
			cart = quote.lines.map((line) => ({ productId: line.productId, qty: line.qty }));
			writeCart(cart);
		}
		loading = false;
	}

	onMount(() => {
		cart = readCart();
		void refresh();
	});

	function setQty(productId: string, qty: number) {
		cart = qty <= 0 ? cart.filter((line) => line.productId !== productId) : cart.map((line) => (line.productId === productId ? { ...line, qty: Math.min(MAX_QTY, qty) } : line));
		writeCart(cart);
		void refresh();
	}

	async function pay(provider: 'stripe' | 'paypal', event: Event) {
		event.preventDefault();
		error = '';
		paying = provider;
		try {
			const res = await fetch('/api/shop/checkout', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ cart, email, provider, lang })
			});
			const body = (await res.json().catch(() => null)) as { url?: string; message?: string } | null;
			if (!res.ok || !body?.url) throw new Error(body?.message || publicText(lang, 'errCheckout'));
			window.location.href = body.url;
		} catch (err) {
			error = err instanceof Error ? err.message : publicText(lang, 'errCheckout');
			paying = null;
		}
	}
</script>

<section class="cart">
	<h1>{publicText(lang, 'cart')}</h1>
	{#if loading && !quote}
		<p class="cart-muted">…</p>
	{:else if !quote || quote.lines.length === 0}
		<p class="cart-muted">{publicText(lang, 'cartEmpty')}</p>
		<a class="cart-link" href={localHref(locale(), SHOP_PATH)}>{publicText(lang, 'continueShopping')}</a>
	{:else}
		<ul class="cart-lines">
			{#each quote.lines as line (line.productId)}
				<li class="cart-line">
					<div class="cart-thumb">{#if line.image}<img src={line.image} alt="" />{/if}</div>
					<div class="cart-name">
						<a href={localHref(locale(), productPath(line.slug))}>{line.title}</a>
						<span class="cart-muted">{formatMoney(line.unitCents, quote.currency, lang)}</span>
					</div>
					{#if line.kind === 'physical'}
						<label class="cart-qty">
							<span class="sr-only">{publicText(lang, 'quantity')}</span>
							<input type="number" min="0" max={line.maxQty} value={line.qty} onchange={(e) => setQty(line.productId, Number(e.currentTarget.value))} />
						</label>
					{:else}
						<span class="cart-muted">{publicText(lang, 'digitalProduct')}</span>
					{/if}
					<span class="cart-amount">{formatMoney(line.unitCents * line.qty, quote.currency, lang)}</span>
					<button type="button" class="cart-remove" onclick={() => setQty(line.productId, 0)}>{publicText(lang, 'remove')}</button>
				</li>
			{/each}
		</ul>

		<dl class="cart-totals">
			<div><dt>{publicText(lang, 'subtotal')}</dt><dd>{formatMoney(quote.totals.subtotalCents, quote.currency, lang)}</dd></div>
			{#if quote.lines.some((line) => line.kind === 'physical')}
				<div><dt>{publicText(lang, 'shipping')}</dt><dd>{quote.totals.shippingCents === 0 ? publicText(lang, 'shippingFree') : formatMoney(quote.totals.shippingCents, quote.currency, lang)}</dd></div>
			{/if}
			<div class="cart-total"><dt>{publicText(lang, 'total')}</dt><dd>{formatMoney(quote.totals.totalCents, quote.currency, lang)}</dd></div>
			<p class="cart-muted">{publicText(lang, 'vatIncluded', { amount: formatMoney(quote.totals.vatCents, quote.currency, lang) })}</p>
		</dl>

		{#if quote.providers.stripe || quote.providers.paypal}
			<form class="cart-pay" onsubmit={(e) => pay(quote?.providers.stripe ? 'stripe' : 'paypal', e)}>
				<label class="cart-email">
					<span>{publicText(lang, 'checkoutEmail')}</span>
					<input type="email" required autocomplete="email" bind:value={email} maxlength="200" />
				</label>
				{#if error}<p class="cart-error" role="alert">{error}</p>{/if}
				<div class="cart-buttons">
					{#if quote.providers.stripe}
						<button type="submit" class="cart-button" disabled={paying !== null}>{publicText(lang, 'payCard')}</button>
					{/if}
					{#if quote.providers.paypal}
						<button type="button" class="cart-button secondary" disabled={paying !== null || !email} onclick={(e) => pay('paypal', e)}>{publicText(lang, 'payPaypal')}</button>
					{/if}
				</div>
			</form>
		{:else}
			<p class="cart-muted">{publicText(lang, 'payUnavailable')}</p>
		{/if}
	{/if}
</section>

<style>
	.cart {
		max-width: 860px;
		margin: 0 auto;
		padding: 56px 24px 80px;
	}

	h1 {
		margin: 0 0 2rem;
		font-size: clamp(2rem, 4vw, 2.5rem);
		font-weight: 700;
	}

	.cart-muted {
		color: var(--site-muted, #6b7280);
		font-size: 0.9375rem;
	}

	.cart-link,
	.cart-name a {
		color: inherit;
		font-weight: 600;
	}

	.cart-lines {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.cart-line {
		display: grid;
		grid-template-columns: 4rem minmax(0, 1fr) auto auto auto;
		align-items: center;
		gap: 1rem;
		padding: 1rem 0;
		border-bottom: 1px solid color-mix(in srgb, currentColor 12%, transparent);
	}

	.cart-thumb {
		width: 4rem;
		height: 4rem;
		overflow: hidden;
		border-radius: 8px;
		background: color-mix(in srgb, currentColor 6%, transparent);
	}

	.cart-thumb img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.cart-name {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		min-width: 0;
	}

	.cart-qty input,
	.cart-email input {
		min-height: 2.5rem;
		padding: 0.5rem 0.75rem;
		border: 1px solid color-mix(in srgb, currentColor 22%, transparent);
		border-radius: var(--site-radius, 10px);
		background: transparent;
		color: inherit;
		font: inherit;
	}

	.cart-qty input {
		width: 4.5rem;
	}

	.cart-amount {
		font-weight: 600;
	}

	.cart-remove {
		padding: 0;
		border: 0;
		background: none;
		color: var(--site-muted, #6b7280);
		font: inherit;
		font-size: 0.875rem;
		text-decoration: underline;
		cursor: pointer;
	}

	.cart-totals {
		margin: 1.5rem 0 0 auto;
		max-width: 22rem;
	}

	.cart-totals div {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
		padding: 0.375rem 0;
	}

	.cart-totals dt,
	.cart-totals dd {
		margin: 0;
	}

	.cart-total {
		font-size: 1.125rem;
		font-weight: 700;
		border-top: 1px solid color-mix(in srgb, currentColor 12%, transparent);
		margin-top: 0.25rem;
		padding-top: 0.75rem !important;
	}

	.cart-pay {
		display: flex;
		flex-direction: column;
		gap: 1rem;
		max-width: 22rem;
		margin: 2rem 0 0 auto;
	}

	.cart-email {
		display: flex;
		flex-direction: column;
		gap: 0.375rem;
		font-size: 0.875rem;
		font-weight: 600;
	}

	.cart-buttons {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	.cart-button {
		min-height: 2.875rem;
		padding: 0.75rem 1.25rem;
		border: 0;
		border-radius: var(--site-radius, 10px);
		background: var(--site-primary, #111827);
		color: var(--site-bg, #ffffff);
		font: inherit;
		font-weight: 600;
		cursor: pointer;
	}

	.cart-button.secondary {
		background: #ffc439;
		color: #111827;
	}

	.cart-button:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.cart-error {
		margin: 0;
		color: #b91c1c;
		font-size: 0.875rem;
	}

	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}

	@media (max-width: 640px) {
		.cart-line {
			grid-template-columns: 3.5rem minmax(0, 1fr) auto;
		}

		.cart-amount,
		.cart-remove {
			grid-column: 2 / -1;
			justify-self: start;
		}
	}
</style>
