/**
 * LIGHTFRAME — POST /api/shop/checkout { cart, email, provider, lang } :
 * Crée la commande (paiement ponctuel) ou l'abonnement (produit récurrent) et renvoie l'URL de
 * paiement via la prise Paiement standard (`PaymentProviderAdapter`).
 */
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getEnvString } from '#lib/server/platform.js';
import { CheckoutError, createOrder, priceCart } from '#lib/server/shop/checkout.js';
import { getPaymentProvider } from '#lib/server/shop/payment-provider.js';
import { shopContext } from '#lib/server/shop/public.js';
import { getProduct, providerKeys } from '#lib/server/shop/store.js';
import { createPendingSubscription } from '#lib/server/shop/subscriptions.js';
import { publicText } from '#lib/content-i18n/public-text.js';
import { isBillingInterval, orderPath, parseCart } from '#lib/utils/shop.js';
import { isSiteLanguage } from '#lib/utils/site-settings.js';

const MESSAGES = { empty: 'cartEmpty', unavailable: 'errUnavailable', stock: 'errStock', provider: 'payUnavailable', email: 'errEmail' } as const;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const POST: RequestHandler = async ({ request, url }) => {
	const { site, db, settings } = await shopContext();
	const body = (await request.json().catch(() => null)) as { cart?: unknown; email?: unknown; provider?: unknown; lang?: unknown } | null;
	const lang = isSiteLanguage(body?.lang) ? body.lang : (site.settings?.language ?? 'fr');
	const providerId = typeof body?.provider === 'string' ? body.provider.trim().toLowerCase() : '';
	const adapter = getPaymentProvider(providerId);
	const secret = getEnvString('BETTER_AUTH_SECRET');
	if (!adapter || !secret || !adapter.isConfigured(settings)) throw error(400, publicText(lang, 'payUnavailable'));

	const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
	if (!EMAIL_RE.test(email) || email.length > 200) throw error(400, publicText(lang, 'errEmail'));

	const cart = parseCart(body?.cart);
	if (cart.length === 0) throw error(400, publicText(lang, 'cartEmpty'));

	// Rate-limit : au plus 5 commandes en attente par adresse et par heure.
	const recent = await db
		.prepare("SELECT COUNT(*) AS n FROM orders WHERE site_id = ?1 AND email = ?2 AND status = 'pending' AND created_at > ?3")
		.bind(site.id, email, new Date(Date.now() - 3600_000).toISOString())
		.first<{ n: number }>();
	if (Number(recent?.n ?? 0) >= 5) throw error(429, publicText(lang, 'errTooMany'));

	try {
		const keys = await providerKeys(db, site.id, secret);

		// Cas abonnement récurrent (1 seul produit récurrent à la fois).
		if (cart.length === 1) {
			const single = await getProduct(db, site.id, cart[0].productId);
			if (single && single.status === 'published' && isBillingInterval(single.billing_interval)) {
				if (!adapter.supportsSubscriptions || !adapter.startSubscriptionCheckout) {
					throw error(400, publicText(lang, 'payUnavailable'));
				}
				const subscription = await createPendingSubscription(db, {
					siteId: site.id,
					productId: single.id,
					email,
					provider: adapter.id,
					billingInterval: single.billing_interval,
					priceCents: single.price_cents,
					currency: settings.currency
				});
				const { checkoutUrl } = await adapter.startSubscriptionCheckout({
					db,
					keys,
					product: single,
					subscription,
					urls: {
						success: `${url.origin}/shop?subscribed=1&sub=${encodeURIComponent(subscription.id)}`,
						cancel: `${url.origin}/cart`
					}
				});
				return Response.json({ url: checkoutUrl, mode: 'subscription', subscriptionId: subscription.id });
			}
		}

		// Cas commande ponctuelle classique (panier produits physiques / numériques).
		const lines = await priceCart(db, site.id, cart);
		const order = await createOrder(db, {
			siteId: site.id,
			lines,
			settings,
			email,
			provider: adapter.id === 'paypal' ? 'paypal' : 'stripe',
			lang
		});
		const success =
			adapter.id === 'paypal'
				? `${url.origin}/api/shop/paypal/return?order=${order.id}`
				: `${url.origin}${orderPath(order.id, order.access_key)}`;
		const cancel = `${url.origin}/cart`;
		const payUrl = await adapter.startOrderCheckout({ db, keys, order, settings, urls: { success, cancel } });
		return Response.json({ url: payUrl, mode: 'payment' });
	} catch (err) {
		if (err instanceof CheckoutError) throw error(400, publicText(lang, MESSAGES[err.code]));
		if (err && typeof err === 'object' && 'status' in err) throw err;
		console.error('[shop] paiement non démarré', err);
		throw error(502, publicText(lang, 'errCheckout'));
	}
};
