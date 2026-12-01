/**
 * LIGHTFRAME — POST /api/shop/stripe/webhook : confirmation de paiement envoyée par Stripe.
 * Signature vérifiée avec le secret de webhook du site ; une commande n'est validée qu'une fois.
 * À déclarer dans Stripe : événements checkout.session.completed et checkout.session.async_payment_succeeded.
 */
import { env, waitUntil } from 'cloudflare:workers';
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { markPaid, verifyStripeSignature } from '#lib/server/shop/checkout.js';
import { notifyPaid } from '#lib/server/shop/notify.js';
import { shopContext } from '#lib/server/shop/public.js';
import { getOrder, providerKeys } from '#lib/server/shop/store.js';

interface StripeSession {
	id: string;
	payment_status?: string;
	metadata?: { order_id?: string };
	customer_details?: { name?: string; email?: string; address?: Record<string, string> };
	shipping_details?: { name?: string; address?: Record<string, string> };
	collected_information?: { shipping_details?: { name?: string; address?: Record<string, string> } };
}

export const POST: RequestHandler = async ({ request, url }) => {
	const { site, db, settings } = await shopContext();
	const secret = typeof env.BETTER_AUTH_SECRET === 'string' ? env.BETTER_AUTH_SECRET : '';
	const keys = await providerKeys(db, site.id, secret);
	const payload = await request.text();
	if (!keys.stripeWebhook || !(await verifyStripeSignature(payload, request.headers.get('stripe-signature'), keys.stripeWebhook))) throw error(400, 'Signature invalide');
	const event = JSON.parse(payload) as { type?: string; data?: { object?: StripeSession } };
	const session = event.data?.object;
	if ((event.type !== 'checkout.session.completed' && event.type !== 'checkout.session.async_payment_succeeded') || !session || session.payment_status !== 'paid') {
		return Response.json({ received: true });
	}
	const order = session.metadata?.order_id ? await getOrder(db, session.metadata.order_id) : null;
	if (!order || order.site_id !== site.id || order.provider !== 'stripe' || order.provider_ref !== session.id) return Response.json({ received: true, ignored: true });
	const shipping = session.collected_information?.shipping_details ?? session.shipping_details;
	const paid = await markPaid(db, order.id, { name: shipping?.name ?? session.customer_details?.name ?? '', address: shipping?.address ?? session.customer_details?.address ?? {} });
	if (paid) waitUntil(notifyPaid(site, settings, paid, url.origin));
	return Response.json({ received: true });
};
