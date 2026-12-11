/**
 * LIGHTFRAME — POST /api/shop/portal { subscriptionId, accessKey } :
 * Crée une session de portail client chez le prestataire de paiement (ex. Stripe Billing Portal)
 * pour permettre à un abonné de mettre à jour sa carte ou résilier son abonnement.
 */
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getEnvString } from '#lib/server/platform.js';
import { getPaymentProvider } from '#lib/server/shop/payment-provider.js';
import { shopContext } from '#lib/server/shop/public.js';
import { providerKeys } from '#lib/server/shop/store.js';
import { getSubscriptionByAccessKey } from '#lib/server/shop/subscriptions.js';

export const POST: RequestHandler = async ({ request, url }) => {
	const { site, db } = await shopContext();
	const body = (await request.json().catch(() => null)) as { subscriptionId?: unknown; accessKey?: unknown } | null;
	const subscriptionId = typeof body?.subscriptionId === 'string' ? body.subscriptionId.trim() : '';
	const accessKey = typeof body?.accessKey === 'string' ? body.accessKey.trim() : '';
	if (!subscriptionId || !accessKey) throw error(400, 'Paramètres manquants.');

	const sub = await getSubscriptionByAccessKey(db, site.id, subscriptionId, accessKey);
	if (!sub || !sub.provider_customer_id) throw error(404, 'Abonnement introuvable.');

	const adapter = getPaymentProvider(sub.provider);
	if (!adapter?.supportsBillingPortal || !adapter.createBillingPortal) {
		throw error(400, 'Portail client non pris en charge par ce prestataire.');
	}

	const secret = getEnvString('BETTER_AUTH_SECRET');
	const keys = await providerKeys(db, site.id, secret);
	const portalUrl = await adapter.createBillingPortal({
		keys,
		providerCustomerId: sub.provider_customer_id,
		returnUrl: `${url.origin}/shop`
	});
	return Response.json({ url: portalUrl });
};
