<!-- LIGHTFRAME — Boutique > Produits : liste. -->
<script lang="ts">
	import { page } from '$app/state';
	import { AppTopbar } from '#lib/components/app/index.js';
	import { Plus, ShoppingBag } from '#lib/components/icons.js';
	import { getLocale } from '#lib/i18n.js';
	import { m } from '#lib/paraglide/messages.js';
	import { formatMoney } from '#lib/utils/shop.js';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	let siteId = $derived(page.params.siteId ?? '');
	let base = $derived(page.url.pathname.replace(/\/+$/, ''));
	const locale = getLocale();
</script>

<svelte:head><title>{m.shop_nav_products()} — Lightframe</title></svelte:head>

<AppTopbar title={m.shop_nav_products()} description={m.shop_products_description()} {siteId} siteSlug={data.siteSlug} monoSite={data.monoSite} />

<div class="wrap">
	<div class="head">
		<a class="btn primary" href="{base}/new"><Plus size={16} /> {m.shop_new_product()}</a>
	</div>
	{#if data.products.length === 0}
		<div class="empty"><ShoppingBag size={26} /><p>{m.shop_products_empty()}</p></div>
	{:else}
		<ul class="list">
			{#each data.products as product (product.id)}
				<li>
					<a class="row" href="{base}/{product.id}">
						<span class="thumb">{#if product.images[0]}<img src={product.images[0]} alt="" />{/if}</span>
						<span class="name">{product.title}<small>{product.kind === 'digital' ? m.shop_kind_digital() : m.shop_kind_physical()}{#if product.kind === 'digital' && !product.hasFile} · {m.shop_file_missing()}{/if}</small></span>
						<span>{formatMoney(product.priceCents, data.currency, locale)}</span>
						<span class="muted">{product.stock === null ? '∞' : product.stock}</span>
						<span class="badge" class:live={product.status === 'published'}>{product.status === 'published' ? m.shop_status_published() : m.common_draft()}</span>
					</a>
				</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.wrap { max-width: 980px; padding: 32px 40px 64px; }
	.head { display: flex; justify-content: flex-end; margin-bottom: 20px; }
	.btn { display: inline-flex; align-items: center; gap: 6px; padding: 10px 16px; border-radius: 10px; font-size: 14px; font-weight: 600; text-decoration: none; }
	.btn.primary { background: var(--color-primary); color: var(--color-on-primary); }
	.list { margin: 0; padding: 0; list-style: none; border: 1px solid var(--color-border); border-radius: 16px; overflow: hidden; background: var(--color-bg-primary); }
	.list li + li { border-top: 1px solid var(--color-border); }
	.row { display: grid; grid-template-columns: 48px minmax(0, 1fr) auto 60px auto; align-items: center; gap: 16px; padding: 12px 16px; color: var(--color-text-primary); text-decoration: none; font-size: 14px; }
	.row:hover { background: var(--color-bg-secondary); }
	.thumb { width: 48px; height: 48px; border-radius: 8px; overflow: hidden; background: var(--color-bg-tertiary); }
	.thumb img { width: 100%; height: 100%; object-fit: cover; }
	.name { display: flex; flex-direction: column; gap: 2px; font-weight: 600; min-width: 0; }
	.name small { font-weight: 400; color: var(--color-text-muted); font-size: 12px; }
	.muted { color: var(--color-text-muted); text-align: right; }
	.badge { padding: 4px 10px; border-radius: 999px; background: var(--color-bg-tertiary); color: var(--color-text-muted); font-size: 12px; font-weight: 600; }
	.badge.live { background: var(--color-success-bg); color: var(--color-success); }
	.empty { display: grid; justify-items: center; gap: 8px; padding: 72px 24px; border: 1px dashed var(--color-border); border-radius: 16px; color: var(--color-text-muted); }
	@media (max-width: 640px) { .wrap { padding: 24px 20px 48px; } .row { grid-template-columns: 40px minmax(0, 1fr) auto; } .row .muted, .row .badge { display: none; } }
</style>
