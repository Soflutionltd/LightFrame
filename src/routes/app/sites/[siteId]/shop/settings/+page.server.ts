/** LIGHTFRAME — Boutique > Réglages : devise, livraison, paiements Stripe et PayPal (administrateur). */
import { env } from 'cloudflare:workers';
import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { parseSettingsForm, shopAdmin, type SettingsFormError } from '#lib/server/shop/admin.js';
import { getShopSettings, saveShopSettings } from '#lib/server/shop/store.js';
import { m } from '#lib/paraglide/messages.js';

const ERRORS: Record<SettingsFormError, () => string> = {
	currency: m.common_invalid_request,
	shipping: m.shop_err_price,
	free: m.shop_err_price,
	countries: m.shop_err_countries,
	email: m.shop_err_email,
	stripe: m.shop_err_stripe,
	webhook: m.shop_err_webhook,
	paypal: m.shop_err_paypal
};

export const load: PageServerLoad = async (event) => {
	const { site, db } = await shopAdmin(event, 'admin');
	return { settings: await getShopSettings(db, site.id), webhookUrl: `${event.url.origin}/api/shop/stripe/webhook` };
};

export const actions: Actions = {
	save: async (event) => {
		const { site, db } = await shopAdmin(event, 'admin');
		const parsed = parseSettingsForm(await event.request.formData());
		if ('error' in parsed) return fail(400, { message: ERRORS[parsed.error]() });
		const secret = env.BETTER_AUTH_SECRET;
		if (typeof secret !== 'string' || secret.length < 32) throw error(500, m.smtp_err_secret());
		await saveShopSettings(db, site.id, parsed.input, secret);
		return { saved: true };
	}
};
