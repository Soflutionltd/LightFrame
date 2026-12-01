<!--
  LIGHTFRAME — Page d'une commande (lien reçu par e-mail ou retour du paiement).
  En attente de paiement, elle se recharge quelques fois le temps que le fournisseur confirme.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { publicText, siteLocale } from '#lib/content-i18n/public-text.js';
	import { clearCart } from '#lib/utils/cart-store.js';
	import { formatMoney, type OrderLine } from '#lib/utils/shop.js';

	let { order }: { order: { number: number; status: string; lines: OrderLine[]; subtotalCents: number; shippingCents: number; vatCents: number; totalCents: number; currency: string; hasDownloads: boolean } } = $props();
	const locale = siteLocale();
	let lang = $derived(locale().lang);

	onMount(() => {
		clearCart();
		let tries = 0;
		const timer = setInterval(() => {
			tries += 1;
			if (order.status !== 'pending' || tries > 30) clearInterval(timer);
			else void invalidateAll();
		}, 4000);
		return () => clearInterval(timer);
	});

	let message = $derived(
		order.status === 'paid'
			? publicText(lang, 'orderPaid')
			: order.status === 'shipped'
				? publicText(lang, 'orderShipped')
				: order.status === 'cancelled'
					? publicText(lang, 'orderCancelled')
					: order.status === 'refunded'
						? publicText(lang, 'orderRefunded')
						: publicText(lang, 'orderPending')
	);
</script>

<section class="order">
	<h1>{publicText(lang, 'orderTitle', { number: order.number })}</h1>
	<p class="order-status" role="status">{message}</p>
	<ul class="order-lines">
		{#each order.lines as line (line.productId)}
			<li><span>{line.title} × {line.qty}</span><span>{formatMoney(line.unitCents * line.qty, order.currency, lang)}</span></li>
		{/each}
		{#if order.shippingCents > 0}
			<li><span>{publicText(lang, 'shipping')}</span><span>{formatMoney(order.shippingCents, order.currency, lang)}</span></li>
		{/if}
		<li class="order-total"><span>{publicText(lang, 'total')}</span><span>{formatMoney(order.totalCents, order.currency, lang)}</span></li>
	</ul>
	<p class="order-muted">{publicText(lang, 'vatIncluded', { amount: formatMoney(order.vatCents, order.currency, lang) })}</p>
	{#if order.hasDownloads && (order.status === 'paid' || order.status === 'shipped')}
		<p class="order-muted">{publicText(lang, 'downloadsHelp')}</p>
	{/if}
</section>

<style>
	.order {
		max-width: 640px;
		margin: 0 auto;
		padding: 56px 24px 80px;
	}

	h1 {
		margin: 0 0 1rem;
		font-size: clamp(1.75rem, 3.5vw, 2.25rem);
		font-weight: 700;
	}

	.order-status {
		margin: 0 0 2rem;
		padding: 1rem 1.25rem;
		border-radius: var(--site-radius, 10px);
		background: color-mix(in srgb, currentColor 6%, transparent);
		line-height: 1.6;
	}

	.order-lines {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.order-lines li {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
		padding: 0.625rem 0;
		border-bottom: 1px solid color-mix(in srgb, currentColor 10%, transparent);
	}

	.order-total {
		font-weight: 700;
	}

	.order-muted {
		margin: 1rem 0 0;
		font-size: 0.9375rem;
		color: var(--site-muted, #6b7280);
	}
</style>
