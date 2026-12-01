<!-- LIGHTFRAME — Boutique > détail d'une commande. -->
<script lang="ts">
	import { page } from '$app/state';
	import { enhance } from '$app/forms';
	import { AppTopbar } from '#lib/components/app/index.js';
	import { ArrowLeft, Mail } from '#lib/components/icons.js';
	import { ui } from '#lib/stores/ui.svelte.js';
	import { getLocale } from '#lib/i18n.js';
	import { m } from '#lib/paraglide/messages.js';
	import { formatMoney } from '#lib/utils/shop.js';
	import { orderStatusLabel } from '#lib/utils/shop-labels.js';
	import type { PageData, SubmitFunction } from './$types';

	let { data }: { data: PageData } = $props();
	let siteId = $derived(page.params.siteId ?? '');
	let listHref = $derived(page.url.pathname.replace(/\/[^/]+$/, ''));
	const locale = getLocale();
	const money = (cents: number) => formatMoney(cents, data.order.currency, locale);
	const date = (iso: string | null) => (iso ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)) : '');
	const ACTION: Record<string, () => string> = { shipped: m.shop_mark_shipped, refunded: m.shop_mark_refunded, cancelled: m.shop_mark_cancelled };
	let addressLines = $derived(Object.entries(data.order.address).filter(([, value]) => value).map(([, value]) => value));

	const report: SubmitFunction = () => async ({ result, update }) => {
		if (result.type === 'failure') ui.error(typeof result.data?.message === 'string' ? result.data.message : m.shop_err_save());
		else if (result.type === 'success' && result.data && 'resent' in result.data) ui.success(m.shop_resent());
		await update();
	};
</script>

<svelte:head><title>#{data.order.number} — Lightframe</title></svelte:head>

<AppTopbar title={m.shop_order_title({ number: data.order.number })} description={m.shop_orders_description()} {siteId} siteSlug={data.siteSlug} monoSite={data.monoSite} />

<div class="wrap">
	<a class="back" href={listHref}><ArrowLeft size={16} /> {m.shop_nav_orders()}</a>
	<section class="card">
		<div class="head">
			<span class="badge {data.order.status}">{orderStatusLabel(data.order.status)}</span>
			<span class="muted">{date(data.order.createdAt)}{#if data.order.paidAt} · {m.shop_paid_on({ date: date(data.order.paidAt) })}{/if}</span>
		</div>
		<ul class="lines">
			{#each data.order.lines as line (line.productId)}
				<li><span>{line.title} × {line.qty}{#if line.kind === 'digital'} <small>{m.shop_kind_digital()}</small>{/if}</span><span>{money(line.unitCents * line.qty)}</span></li>
			{/each}
			{#if data.order.shipping > 0}<li><span>{m.shop_shipping_line()}</span><span>{money(data.order.shipping)}</span></li>{/if}
			<li class="total"><span>{m.shop_total()}</span><span>{money(data.order.total)}</span></li>
		</ul>
		<p class="muted">{m.shop_vat_included({ amount: money(data.order.vat) })}</p>
	</section>

	<section class="card two">
		<div>
			<h2>{m.shop_customer()}</h2>
			<p>{data.order.name}</p>
			<a class="chip" href="mailto:{data.order.email}"><Mail size={14} /> {data.order.email}</a>
		</div>
		{#if addressLines.length}
			<div>
				<h2>{m.shop_address()}</h2>
				{#each addressLines as line, index (index)}<p class="addr">{line}</p>{/each}
			</div>
		{/if}
		<div>
			<h2>{m.shop_payment()}</h2>
			<p>{data.order.provider === 'stripe' ? 'Stripe' : 'PayPal'}</p>
			<p class="muted mono">{data.order.providerRef}</p>
		</div>
	</section>

	{#if data.order.status === 'paid' || data.order.status === 'shipped'}
		<section class="card">
			<form method="POST" action="?/resend" use:enhance={report}>
				<button type="submit" class="btn">{m.shop_resend()}</button>
			</form>
			<p class="muted">{m.shop_resend_help()}</p>
		</section>
	{/if}

	{#if data.next.length}
		<section class="card">
			<div class="actions">
				{#each data.next as next (next)}
					<form method="POST" action="?/status" use:enhance={report}>
						<input type="hidden" name="status" value={next} />
						<button type="submit" class="btn" class:primary={next === 'shipped'}>{ACTION[next]()}</button>
					</form>
				{/each}
			</div>
			<p class="muted">{m.shop_refund_help()}</p>
		</section>
	{/if}
</div>

<style>
	.wrap { display: grid; gap: 16px; max-width: 860px; padding: 32px 40px 64px; }
	.back { display: inline-flex; align-items: center; gap: 6px; color: var(--color-text-secondary); font-size: 14px; text-decoration: none; }
	.card { padding: 24px; border: 1px solid var(--color-border); border-radius: 16px; background: var(--color-bg-primary); font-size: 14px; }
	.two { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 20px; }
	h2 { margin: 0 0 8px; font-size: 13px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--color-text-muted); }
	p { margin: 0 0 4px; }
	.head { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-bottom: 16px; }
	.lines { margin: 0; padding: 0; list-style: none; }
	.lines li { display: flex; justify-content: space-between; gap: 12px; padding: 8px 0; border-bottom: 1px solid var(--color-border); }
	.lines small { color: var(--color-text-muted); }
	.total { font-weight: 700; }
	.muted { margin-top: 10px; color: var(--color-text-muted); font-size: 12.5px; }
	.mono { font-family: var(--font-mono); word-break: break-all; }
	.addr { margin: 0; }
	.chip { display: inline-flex; align-items: center; gap: 6px; margin-top: 6px; color: var(--color-text-primary); }
	.badge { padding: 4px 10px; border-radius: 999px; background: var(--color-bg-tertiary); color: var(--color-text-muted); font-size: 12px; font-weight: 600; }
	.badge.paid { background: var(--color-success-bg); color: var(--color-success); }
	.actions { display: flex; flex-wrap: wrap; gap: 10px; }
	.btn { padding: 10px 16px; border: 1px solid var(--color-border); border-radius: 10px; background: transparent; color: var(--color-text-primary); font-size: 13px; font-weight: 600; cursor: pointer; }
	.btn.primary { border-color: var(--color-primary); background: var(--color-primary); color: var(--color-on-primary); }
	@media (max-width: 640px) { .wrap { padding: 24px 20px 48px; } }
</style>
