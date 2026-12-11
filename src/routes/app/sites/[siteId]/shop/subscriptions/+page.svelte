<!-- LIGHTFRAME — Boutique > Abonnements récurrents. -->
<script lang="ts">
	import { page } from '$app/state';
	import { AppTopbar } from '#lib/components/app/index.js';
	import { getLocale } from '#lib/i18n.js';
	import { m } from '#lib/paraglide/messages.js';
	import { formatMoney } from '#lib/utils/shop.js';
	import type { SubscriptionStatus } from '#lib/server/shop/subscriptions.js';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let siteId = $derived(page.params.siteId ?? '');
	let basePath = $derived(data.monoSite ? '/admin/shop/subscriptions' : `/app/sites/${siteId}/shop/subscriptions`);
	const locale = getLocale();

	function formatDate(iso: string | null): string {
		if (!iso) return '—';
		return new Intl.DateTimeFormat(locale, { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(iso));
	}

	function statusLabel(status: SubscriptionStatus): string {
		switch (status) {
			case 'active':
				return m.shop_sub_status_active();
			case 'trialing':
				return m.shop_sub_status_trialing();
			case 'past_due':
				return m.shop_sub_status_past_due();
			case 'canceled':
				return m.shop_sub_status_canceled();
			case 'expired':
				return m.shop_sub_status_expired();
			default:
				return m.shop_sub_status_incomplete();
		}
	}

	const FILTERS = [
		{ id: 'all', label: m.shop_sub_filter_all },
		{ id: 'active', label: m.shop_sub_status_active },
		{ id: 'trialing', label: m.shop_sub_status_trialing },
		{ id: 'past_due', label: m.shop_sub_status_past_due },
		{ id: 'canceled', label: m.shop_sub_status_canceled }
	] as const;
</script>

<svelte:head>
	<title>{m.shop_nav_subscriptions()} | Lightframe</title>
</svelte:head>

<AppTopbar
	title={m.shop_nav_subscriptions()}
	description={m.shop_sub_description()}
	{siteId}
	siteSlug={data.siteSlug}
	monoSite={data.monoSite}
/>

<div class="wrap">
	<div class="toolbar">
		<div class="tabs" role="tablist">
			{#each FILTERS as filter (filter.id)}
				<a
					href={filter.id === 'all' ? basePath : `${basePath}?status=${filter.id}`}
					class="tab"
					class:active={data.filterStatus === filter.id}
					role="tab"
					aria-selected={data.filterStatus === filter.id}
				>
					{filter.label()}
				</a>
			{/each}
		</div>
		<span class="counter">{m.shop_sub_active_count({ count: String(data.activeCount) })}</span>
	</div>

	{#if data.subscriptions.length === 0}
		<div class="empty-card">
			<p>{m.shop_sub_empty()}</p>
		</div>
	{:else}
		<div class="table-wrap">
			<table>
				<thead>
					<tr>
						<th>{m.shop_sub_col_customer()}</th>
						<th>{m.shop_sub_col_product()}</th>
						<th>{m.shop_sub_col_amount()}</th>
						<th>{m.common_status()}</th>
						<th>{m.shop_sub_col_period_end()}</th>
					</tr>
				</thead>
				<tbody>
					{#each data.subscriptions as sub (sub.id)}
						<tr>
							<td>
								<div class="email">{sub.email}</div>
								{#if sub.customer_name}<div class="muted">{sub.customer_name}</div>{/if}
							</td>
							<td>{sub.product_title ?? sub.product_id}</td>
							<td>
								{formatMoney(sub.price_cents, sub.currency, locale)}
								<span class="muted">
									/ {sub.billing_interval === 'year' ? m.shop_billing_year_short() : m.shop_billing_month_short()}
								</span>
							</td>
							<td>
								<span class="badge status-{sub.status}">{statusLabel(sub.status)}</span>
							</td>
							<td>{formatDate(sub.current_period_end)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</div>

<style>
	.wrap {
		max-width: 1040px;
		padding: 28px 36px 64px;
		display: grid;
		gap: 16px;
	}
	.toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}
	.tabs {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.tab {
		padding: 6px 12px;
		border-radius: 999px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
		color: var(--color-text-secondary);
		font-size: 13px;
		font-weight: 500;
		text-decoration: none;
	}
	.tab.active {
		background: var(--color-text-primary);
		color: var(--color-bg-primary);
		border-color: var(--color-text-primary);
	}
	.counter {
		font-size: 13px;
		color: var(--color-text-secondary);
		font-weight: 500;
	}
	.empty-card {
		padding: 36px;
		border: 1px dashed var(--color-border);
		border-radius: 16px;
		text-align: center;
		color: var(--color-text-secondary);
	}
	.table-wrap {
		overflow-x: auto;
		border: 1px solid var(--color-border);
		border-radius: 14px;
		background: var(--color-bg-primary);
	}
	table {
		width: 100%;
		border-collapse: collapse;
		font-size: 14px;
	}
	th,
	td {
		text-align: left;
		padding: 12px 16px;
		border-bottom: 1px solid var(--color-border);
	}
	th {
		font-size: 12px;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--color-text-secondary);
	}
	tr:last-child td {
		border-bottom: none;
	}
	.email {
		font-weight: 500;
	}
	.muted {
		font-size: 12px;
		color: var(--color-text-secondary);
	}
	.badge {
		display: inline-block;
		padding: 3px 9px;
		border-radius: 999px;
		font-size: 12px;
		font-weight: 600;
	}
	.badge.status-active,
	.badge.status-trialing {
		background: color-mix(in srgb, #16a34a 14%, transparent);
		color: #15803d;
	}
	.badge.status-past_due {
		background: color-mix(in srgb, #d97706 16%, transparent);
		color: #b45309;
	}
	.badge.status-canceled,
	.badge.status-expired,
	.badge.status-incomplete {
		background: color-mix(in srgb, #6b7280 15%, transparent);
		color: #4b5563;
	}
</style>
