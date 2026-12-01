/**
 * LIGHTFRAME — POST /api/shop/checkout { cart, email, provider, lang } : crée la commande et
 * renvoie l'adresse de paiement (Stripe Checkout ou PayPal).
 */
import { env } from 'cloudflare:workers';
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { CheckoutError, createOrder, priceCart, startPaypal, startStripe } from '#lib/server/shop/checkout.js';
import { shopContext } from '#lib/server/shop/public.js';
import { providerKeys } from '#lib/server/shop/store.js';
import { publicText } from '#lib/content-i18n/public-text.js';
import { isSiteLanguage } from '#lib/utils/site-settings.js';
import { orderPath, parseCart } from '#lib/utils/shop.js';

const MESSAGES = { empty: 'cartEmpty', unavailable: 'errUnavailable', stock: 'errStock', provider: 'payUnavailable', email: 'errEmail' } as const;

export const POST: RequestHandler = async ({ request, url }) => {
	const { site, db, settings } = await shopContext();
	const body = (await request.json().catch(() => null)) as { cart?: unknown; email?: unknown; provider?: unknown; lang?: unknown } | null;
	const lang = isSiteLanguage(body?.lang) ? body.lang : (site.settings?.language ?? 'fr');
	const provider = body?.provider === 'paypal' ? 'paypal' : body?.provider === 'stripe' ? 'stripe' : null;
	const secret = typeof env.BETTER_AUTH_SECRET === 'string' ? env.BETTER_AUTH_SECRET : '';
	if (!provider || !secret) throw error(400, publicText(lang, 'payUnavailable'));
	if ((provider === 'stripe' && !(settings.stripe && settings.stripeWebhook)) || (provider === 'paypal' && !settings.paypal)) throw error(400, publicText(lang, 'payUnavailable'));
	const email = typeof body?.email === 'string' ? body.email : '';
	// Au plus 5 commandes en attente par adresse et par heure : pas de file de commandes fantômes.
	const recent = await db
		.prepare("SELECT COUNT(*) AS n FROM orders WHERE site_id = ?1 AND email = ?2 AND status = 'pending' AND created_at > ?3")
		.bind(site.id, email.trim().toLowerCase(), new Date(Date.now() - 3600_000).toISOString())
		.first<{ n: number }>();
	if (Number(recent?.n ?? 0) >= 5) throw error(429, publicText(lang, 'errTooMany'));
	try {
		const lines = await priceCart(db, site.id, parseCart(body?.cart));
		const order = await createOrder(db, { siteId: site.id, lines, settings, email, provider, lang });
		const keys = await providerKeys(db, site.id, secret);
		const success = `${url.origin}${orderPath(order.id, order.access_key)}`;
		const cancel = `${url.origin}/cart`;
		const payUrl =
			provider === 'stripe'
				? await startStripe(db, keys, order, settings, { success, cancel })
				: await startPaypal(db, keys, order, { success: `${url.origin}/api/shop/paypal/return?order=${order.id}`, cancel });
		return Response.json({ url: payUrl });
	} catch (err) {
		if (err instanceof CheckoutError) throw error(400, publicText(lang, MESSAGES[err.code]));
		console.error('[shop] paiement non démarré', err);
		throw error(502, publicText(lang, 'errCheckout'));
	}
};
