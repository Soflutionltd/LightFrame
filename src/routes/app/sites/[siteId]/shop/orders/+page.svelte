<!-- LIGHTFRAME — Boutique > Commandes : liste. -->
<script lang="ts">
	import { page } from '$app/state';
	import { AppTopbar } from '#lib/components/app/index.js';
	import { ShoppingBag } from '#lib/components/icons.js';
	import { getLocale } from '#lib/i18n.js';
	import { m } from '#lib/paraglide/messages.js';
	import { formatMoney } from '#lib/utils/shop.js';
	import { orderStatusLabel } from '#lib/utils/shop-labels.js';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	let siteId = $derived(page.params.siteId ?? '');
	let base = $derived(page.url.pathname.replace(/\/+$/, ''));
	const locale = getLocale();
	const date = (iso: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
</script>

<svelte:head><title>{m.shop_nav_orders()} — Lightframe</title></svelte:head>

<AppTopbar title={m.shop_nav_orders()} description={m.shop_orders_description()} {siteId} siteSlug={data.siteSlug} monoSite={data.monoSite} />

<div class="wrap">
	{#if data.orders.length === 0}
		<div class="empty"><ShoppingBag size={26} /><p>{m.shop_orders_empty()}</p></div>
	{:else}
		<ul class="list">
			{#each data.orders as order (order.id)}
				<li>
					<a class="row" href="{base}/{order.id}">
						<span class="num">#{order.number}</span>
						<span class="who">{order.name || order.email}<small>{date(order.createdAt)} · {order.provider === 'stripe' ? 'Stripe' : 'PayPal'}</small></span>
						<span class="total">{formatMoney(order.total, order.currency, locale)}</span>
						<span class="badge {order.status}">{orderStatusLabel(order.status)}</span>
					</a>
				</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.wrap { max-width: 980px; padding: 32px 40px 64px; }
	.list { margin: 0; padding: 0; list-style: none; border: 1px solid var(--color-border); border-radius: 16px; overflow: hidden; background: var(--color-bg-primary); }
	.list li + li { border-top: 1px solid var(--color-border); }
	.row { display: grid; grid-template-columns: 72px minmax(0, 1fr) auto auto; align-items: center; gap: 16px; padding: 14px 16px; color: var(--color-text-primary); text-decoration: none; font-size: 14px; }
	.row:hover { background: var(--color-bg-secondary); }
	.num { font-weight: 700; }
	.who { display: flex; flex-direction: column; gap: 2px; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
	.who small { color: var(--color-text-muted); font-size: 12px; }
	.total { font-weight: 600; }
	.badge { padding: 4px 10px; border-radius: 999px; background: var(--color-bg-tertiary); color: var(--color-text-muted); font-size: 12px; font-weight: 600; }
	.badge.paid { background: var(--color-success-bg); color: var(--color-success); }
	.badge.shipped { background: color-mix(in srgb, var(--color-primary) 12%, transparent); color: var(--color-primary); }
	.empty { display: grid; justify-items: center; gap: 8px; padding: 72px 24px; border: 1px dashed var(--color-border); border-radius: 16px; color: var(--color-text-muted); }
	@media (max-width: 640px) { .wrap { padding: 24px 20px 48px; } .row { grid-template-columns: 56px minmax(0, 1fr) auto; } .badge { grid-column: 2 / -1; justify-self: start; } }
</style>
