<!-- LIGHTFRAME — Boutique > Réglages. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import { enhance } from '$app/forms';
	import { AppTopbar } from '#lib/components/app/index.js';
	import { Check, Loader2, Save } from '#lib/components/icons.js';
	import { ui } from '#lib/stores/ui.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { CURRENCIES } from '#lib/utils/shop.js';
	import type { PageData, SubmitFunction } from './$types';

	let { data }: { data: PageData } = $props();
	let siteId = $derived(page.params.siteId ?? '');
	const initial = untrack(() => data.settings);
	const cents = (value: number | null) => (value === null ? '' : (value / 100).toFixed(2));
	let busy = $state(false);

	const submit: SubmitFunction = () => {
		busy = true;
		return async ({ result, update }) => {
			busy = false;
			if (result.type === 'failure') ui.error(typeof result.data?.message === 'string' ? result.data.message : m.shop_err_save());
			else if (result.type === 'success') ui.success(m.shop_settings_saved());
			await update({ reset: false });
		};
	};
</script>

<svelte:head><title>{m.shop_nav_settings()} — Lightframe</title></svelte:head>

<AppTopbar title={m.shop_nav_settings()} description={m.shop_settings_description()} {siteId} siteSlug={data.siteSlug} monoSite={data.monoSite} />

<form class="wrap" method="POST" action="?/save" use:enhance={submit}>
	<section class="card">
		<h2>{m.shop_settings_sales()}</h2>
		<div class="grid">
			<label class="field"><span>{m.shop_currency()}</span>
				<select name="currency" value={initial.currency}>{#each CURRENCIES as currency (currency)}<option value={currency}>{currency}</option>{/each}</select>
			</label>
			<label class="field"><span>{m.shop_notify_email()}</span><input type="email" name="notifyEmail" value={initial.notifyEmail} placeholder={m.shop_notify_owner()} /></label>
			<label class="field"><span>{m.shop_shipping_fee()}</span><input name="shipping" value={cents(initial.shippingCents)} inputmode="decimal" /></label>
			<label class="field"><span>{m.shop_free_shipping()}</span><input name="freeShipping" value={cents(initial.freeShippingCents)} inputmode="decimal" placeholder="—" /></label>
			<label class="field wide"><span>{m.shop_countries()}</span><input name="countries" value={initial.countries.join(', ')} placeholder="FR, BE, CH" /></label>
		</div>
		<p class="help">{m.shop_vat_help()}</p>
	</section>

	<section class="card">
		<h2>Stripe {#if initial.stripe && initial.stripeWebhook}<span class="ok"><Check size={14} /> {m.shop_connected()}</span>{/if}</h2>
		<div class="grid">
			<label class="field wide"><span>{m.shop_stripe_secret()}</span><input type="password" name="stripeSecret" autocomplete="off" placeholder={initial.stripe ? m.smtp_password_kept() : 'sk_live_…'} /></label>
			<label class="field wide"><span>{m.shop_stripe_webhook()}</span><input type="password" name="stripeWebhook" autocomplete="off" placeholder={initial.stripeWebhook ? m.smtp_password_kept() : 'whsec_…'} /></label>
		</div>
		<p class="help">{m.shop_stripe_help({ url: data.webhookUrl })}</p>
		{#if initial.stripe}<label class="check"><input type="checkbox" name="stripeSecret_remove" /> {m.shop_disconnect()}</label>{/if}
	</section>

	<section class="card">
		<h2>PayPal {#if initial.paypal}<span class="ok"><Check size={14} /> {m.shop_connected()}</span>{/if}</h2>
		<div class="grid">
			<label class="field wide"><span>{m.shop_paypal_client()}</span><input name="paypalClientId" value={initial.paypalClientId} autocomplete="off" spellcheck="false" /></label>
			<label class="field wide"><span>{m.shop_paypal_secret()}</span><input type="password" name="paypalSecret" autocomplete="off" placeholder={initial.paypal ? m.smtp_password_kept() : ''} /></label>
			<label class="field"><span>{m.shop_paypal_mode()}</span>
				<select name="paypalMode" value={initial.paypalMode}>
					<option value="sandbox">{m.shop_paypal_sandbox()}</option>
					<option value="live">{m.shop_paypal_live()}</option>
				</select>
			</label>
		</div>
		<p class="help">{m.shop_paypal_help()}</p>
		{#if initial.paypal}<label class="check"><input type="checkbox" name="paypalSecret_remove" /> {m.shop_disconnect()}</label>{/if}
	</section>

	<div class="actions">
		<button type="submit" class="btn primary" disabled={busy}>{#if busy}<Loader2 size={15} class="spin" />{:else}<Save size={15} />{/if} {m.shop_save()}</button>
	</div>
</form>

<style>
	.wrap { display: grid; gap: 16px; max-width: 860px; padding: 32px 40px 64px; }
	.card { padding: 24px; border: 1px solid var(--color-border); border-radius: 16px; background: var(--color-bg-primary); }
	h2 { display: flex; align-items: center; gap: 10px; margin: 0 0 14px; font-size: 16px; }
	.ok { display: inline-flex; align-items: center; gap: 4px; color: var(--color-success); font-size: 12px; font-weight: 600; }
	.grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
	.wide { grid-column: 1 / -1; }
	.field { display: flex; flex-direction: column; gap: 6px; font-size: 13px; font-weight: 600; min-width: 0; }
	.field input, .field select { padding: 10px 12px; border: 1px solid var(--color-border); border-radius: 10px; background: var(--color-bg-primary); color: var(--color-text-primary); font: inherit; font-size: 14px; font-weight: 400; }
	.help { margin: 12px 0 0; font-size: 12.5px; line-height: 1.55; color: var(--color-text-secondary); overflow-wrap: anywhere; }
	.check { display: flex; align-items: center; gap: 8px; margin-top: 12px; font-size: 13px; color: var(--color-error); }
	.actions { display: flex; justify-content: flex-end; }
	.btn { display: inline-flex; align-items: center; gap: 6px; padding: 10px 18px; border: 1px solid var(--color-primary); border-radius: 10px; background: var(--color-primary); color: var(--color-on-primary); font-size: 14px; font-weight: 600; cursor: pointer; }
	.btn:disabled { opacity: 0.6; }
	.btn :global(.spin) { animation: spin 1s linear infinite; }
	@keyframes spin { to { transform: rotate(360deg); } }
	@media (max-width: 640px) { .wrap { padding: 24px 20px 48px; } .grid { grid-template-columns: 1fr; } }
</style>
