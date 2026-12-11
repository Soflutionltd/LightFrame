<!-- LIGHTFRAME — Boutique > fiche d'un produit. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import { enhance } from '$app/forms';
	import { AppTopbar, MediaPicker } from '#lib/components/app/index.js';
	import { ArrowLeft, Image, Loader2, Save, Trash2, Upload, X } from '#lib/components/icons.js';
	import { ui } from '#lib/stores/ui.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageData, SubmitFunction } from './$types';

	let { data }: { data: PageData } = $props();
	let siteId = $derived(page.params.siteId ?? '');
	let listHref = $derived(page.url.pathname.replace(/\/[^/]+$/, ''));
	const initial = untrack(() => data.product);
	let title = $state(initial?.title ?? '');
	let slug = $state(initial?.slug ?? '');
	let description = $state(initial?.description ?? '');
	let price = $state(initial ? (initial.priceCents / 100).toFixed(2) : '');
	let vat = $state(initial ? String(initial.vatBps / 100) : '20');
	let kind = $state<'physical' | 'digital'>(initial?.kind ?? 'physical');
	let billingInterval = $state<'' | 'month' | 'year'>(initial?.billingInterval ?? '');
	let trialDays = $state(initial?.trialDays ? String(initial.trialDays) : '');
	let stock = $state(initial?.stock === null || initial?.stock === undefined ? '' : String(initial.stock));
	let images = $state<string[]>(initial ? [...initial.images] : []);
	let status = $state<'draft' | 'published'>(untrack(() => data.status));
	let picking = $state(false);
	let busy = $state<string | null>(null);

	function submit(kindName: string, success?: string): SubmitFunction {
		return () => {
			busy = kindName;
			return async ({ result, update }) => {
				busy = null;
				if (result.type === 'failure') ui.error(typeof result.data?.message === 'string' ? result.data.message : m.shop_err_save());
				else if (result.type === 'error') ui.error(result.error instanceof Error ? result.error.message : m.shop_err_save());
				else if (success) ui.success(success);
				await update({ reset: false });
			};
		};
	}
</script>

<svelte:head><title>{title || m.shop_new_product()} — Lightframe</title></svelte:head>

<AppTopbar title={data.product ? m.shop_edit_product() : m.shop_new_product()} description={m.shop_products_description()} {siteId} siteSlug={data.siteSlug} monoSite={data.monoSite} />

<div class="wrap">
	<a class="back" href={listHref}><ArrowLeft size={16} /> {m.shop_nav_products()}</a>
	<form method="POST" action="?/save" class="card" use:enhance={submit('save', m.shop_saved())}>
		<div class="grid">
			<label class="field wide"><span>{m.common_title()}</span><input name="title" bind:value={title} required maxlength="200" /></label>
			<label class="field wide"><span>{m.common_slug()}</span><input name="slug" bind:value={slug} placeholder={m.shop_slug_auto()} pattern="[a-z0-9]+(-[a-z0-9]+)*" /></label>
			<label class="field wide"><span>{m.shop_description()}</span><textarea name="description" rows="6" bind:value={description} maxlength="10000"></textarea></label>
			<label class="field"><span>{m.shop_price({ currency: data.currency })}</span><input name="price" bind:value={price} required inputmode="decimal" placeholder="49,00" /></label>
			<label class="field"><span>{m.shop_vat()}</span><input name="vat" bind:value={vat} inputmode="decimal" /></label>
			<label class="field"><span>{m.shop_kind()}</span>
				<select name="kind" bind:value={kind}>
					<option value="physical">{m.shop_kind_physical()}</option>
					<option value="digital">{m.shop_kind_digital()}</option>
				</select>
			</label>
			<label class="field"><span>{m.shop_billing_interval()}</span>
				<select name="billingInterval" bind:value={billingInterval}>
					<option value="">{m.shop_billing_once()}</option>
					<option value="month">{m.shop_billing_month()}</option>
					<option value="year">{m.shop_billing_year()}</option>
				</select>
			</label>
			{#if billingInterval}
				<label class="field"><span>{m.shop_trial_days()}</span><input name="trialDays" bind:value={trialDays} inputmode="numeric" placeholder="0" /></label>
			{/if}
			<label class="field"><span>{m.shop_stock()}</span><input name="stock" bind:value={stock} inputmode="numeric" placeholder="∞" /></label>
			<label class="field"><span>{m.common_status()}</span>
				<select name="status" bind:value={status}>
					<option value="draft">{m.common_draft()}</option>
					<option value="published">{m.shop_status_published()}</option>
				</select>
			</label>
		</div>
		<p class="help">{m.shop_price_help()}</p>

		<div class="field wide">
			<span>{m.shop_images()}</span>
			<div class="images">
				{#each images as image, index (image + index)}
					<div class="image">
						<img src={image} alt="" />
						<input type="hidden" name="images" value={image} />
						<button type="button" aria-label={m.common_remove()} onclick={() => (images = images.filter((_, at) => at !== index))}><X size={12} /></button>
					</div>
				{/each}
				{#if images.length < 12}
					<button type="button" class="add-image" onclick={() => (picking = true)}><Image size={18} /> {m.shop_add_image()}</button>
				{/if}
			</div>
		</div>

		<div class="actions">
			<button type="submit" class="btn primary" disabled={busy !== null}>{#if busy === 'save'}<Loader2 size={15} class="spin" />{:else}<Save size={15} />{/if} {m.shop_save()}</button>
		</div>
	</form>

	{#if data.product && kind === 'digital'}
		<section class="card">
			<h2>{m.shop_file()}</h2>
			<p class="help">{m.shop_file_help()}</p>
			{#if data.fileName}
				<p class="file-name">{data.fileName}</p>
				<form method="POST" action="?/removeFile" use:enhance={submit('removeFile')}><button type="submit" class="btn" disabled={busy !== null}><Trash2 size={15} /> {m.shop_file_remove()}</button></form>
			{/if}
			<form method="POST" action="?/file" enctype="multipart/form-data" class="upload" use:enhance={submit('file', m.shop_file_saved())}>
				<input type="file" name="file" required />
				<button type="submit" class="btn" disabled={busy !== null}>{#if busy === 'file'}<Loader2 size={15} class="spin" />{:else}<Upload size={15} />{/if} {m.shop_file_upload()}</button>
			</form>
		</section>
	{/if}

	{#if data.product}
		<form method="POST" action="?/delete" use:enhance={(input) => { if (!confirm(m.shop_delete_confirm())) { input.cancel(); return; } return submit('delete')(input); }}>
			<button type="submit" class="btn danger" disabled={busy !== null}><Trash2 size={15} /> {m.shop_delete()}</button>
		</form>
	{/if}
</div>

<MediaPicker open={picking} {siteId} onpick={(url) => (images = [...images, url])} onclose={() => (picking = false)} />

<style>
	.wrap { display: grid; gap: 16px; max-width: 860px; padding: 32px 40px 64px; }
	.back { display: inline-flex; align-items: center; gap: 6px; color: var(--color-text-secondary); font-size: 14px; text-decoration: none; }
	.card { padding: 24px; border: 1px solid var(--color-border); border-radius: 16px; background: var(--color-bg-primary); }
	h2 { margin: 0 0 6px; font-size: 16px; }
	.grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
	.wide { grid-column: 1 / -1; }
	.field { display: flex; flex-direction: column; gap: 6px; font-size: 13px; font-weight: 600; min-width: 0; }
	.field input, .field textarea, .field select { padding: 10px 12px; border: 1px solid var(--color-border); border-radius: 10px; background: var(--color-bg-primary); color: var(--color-text-primary); font: inherit; font-size: 14px; font-weight: 400; }
	.help { margin: 12px 0 0; font-size: 12.5px; line-height: 1.55; color: var(--color-text-secondary); }
	.images { display: flex; flex-wrap: wrap; gap: 10px; }
	.image { position: relative; width: 88px; height: 88px; border-radius: 10px; overflow: hidden; border: 1px solid var(--color-border); }
	.image img { width: 100%; height: 100%; object-fit: cover; }
	.image button { position: absolute; top: 4px; right: 4px; display: grid; place-items: center; width: 22px; height: 22px; border: 0; border-radius: 999px; background: rgba(0, 0, 0, 0.6); color: #fff; cursor: pointer; }
	.add-image { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; width: 88px; height: 88px; border: 1px dashed var(--color-border); border-radius: 10px; background: none; color: var(--color-text-secondary); font-size: 11px; cursor: pointer; }
	.actions, .upload { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-top: 16px; }
	.file-name { margin: 12px 0; font-weight: 600; font-size: 14px; }
	.btn { display: inline-flex; align-items: center; gap: 6px; padding: 10px 16px; border: 1px solid var(--color-border); border-radius: 10px; background: transparent; color: var(--color-text-primary); font-size: 13px; font-weight: 600; cursor: pointer; }
	.btn:disabled { opacity: 0.6; cursor: default; }
	.btn.primary { border-color: var(--color-primary); background: var(--color-primary); color: var(--color-on-primary); }
	.btn.danger { color: var(--color-error); }
	.btn :global(.spin) { animation: spin 1s linear infinite; }
	@keyframes spin { to { transform: rotate(360deg); } }
	@media (max-width: 640px) { .wrap { padding: 24px 20px 48px; } .grid { grid-template-columns: 1fr; } }
</style>
