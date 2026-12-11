/**
 * LIGHTFRAME — POST /api/shop/stripe/webhook : confirmation de paiement et synchronisation des
 * abonnements envoyées par Stripe.
 * Signature vérifiée avec le secret de webhook du site ; chaque événement métier est relayé sur
 * le bus d'événements du site (`emitSiteEvent`) pour alimenter les autres extensions.
 */
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getEnvString, runInBackground } from '#lib/server/platform.js';
import { markPaid } from '#lib/server/shop/checkout.js';
import { notifyPaid } from '#lib/server/shop/notify.js';
import { stripePaymentProvider } from '#lib/server/shop/payment-provider.js';
import { shopContext } from '#lib/server/shop/public.js';
import { getOrder, providerKeys } from '#lib/server/shop/store.js';
import { syncSubscriptionFromProvider } from '#lib/server/shop/subscriptions.js';
import { emitSiteEvent } from '#lib/server/site-events.js';

export const POST: RequestHandler = async ({ request, url }) => {
	const { site, db, settings } = await shopContext();
	const secret = getEnvString('BETTER_AUTH_SECRET');
	const keys = await providerKeys(db, site.id, secret);
	const payload = await request.text();

	let parsed;
	try {
		parsed = await stripePaymentProvider.verifyAndParseWebhook!(payload, request.headers, keys);
	} catch {
		throw error(400, 'Signature invalide');
	}

	if (parsed.kind === 'ignored') {
		return Response.json({ received: true });
	}

	if (parsed.kind === 'order.paid') {
		const order = await getOrder(db, parsed.orderId);
		if (!order || order.site_id !== site.id || order.provider !== 'stripe' || order.provider_ref !== parsed.providerRef) {
			return Response.json({ received: true, ignored: true });
		}
		const paid = await markPaid(db, order.id, parsed.details);
		if (paid) {
			runInBackground(notifyPaid(site, settings, paid, url.origin));
			runInBackground(
				emitSiteEvent(
					db,
					site.id,
					'shop.order.paid',
					{
						orderId: paid.order.id,
						orderNumber: paid.order.number,
						email: paid.order.email,
						totalCents: paid.order.total_cents,
						currency: paid.order.currency,
						provider: paid.order.provider
					},
					{ source: 'shop', instanceSecret: secret }
				)
			);
		}
		return Response.json({ received: true });
	}

	// Événements d'abonnement récurrent
	const synced = await syncSubscriptionFromProvider(db, site.id, {
		subscriptionId: parsed.subscriptionId,
		provider: 'stripe',
		providerSubscriptionId: parsed.providerSubscriptionId,
		providerCustomerId: parsed.providerCustomerId,
		customerName: parsed.customerName,
		email: parsed.email,
		status: parsed.status,
		currentPeriodStart: parsed.currentPeriodStart,
		currentPeriodEnd: parsed.currentPeriodEnd,
		cancelAtPeriodEnd: parsed.cancelAtPeriodEnd,
		canceledAt: parsed.canceledAt
	});

	if (synced) {
		const { subscription, previousStatus } = synced;
		const eventData = {
			subscriptionId: subscription.id,
			productId: subscription.product_id,
			email: subscription.email,
			status: subscription.status,
			billingInterval: subscription.billing_interval,
			priceCents: subscription.price_cents,
			currency: subscription.currency,
			provider: subscription.provider,
			currentPeriodEnd: subscription.current_period_end
		};
		if (parsed.kind === 'subscription.activated' || (previousStatus === 'incomplete' && (subscription.status === 'active' || subscription.status === 'trialing'))) {
			runInBackground(emitSiteEvent(db, site.id, 'shop.subscription.activated', eventData, { source: 'shop', instanceSecret: secret }));
		} else if (parsed.kind === 'subscription.renewed') {
			runInBackground(emitSiteEvent(db, site.id, 'shop.subscription.renewed', eventData, { source: 'shop', instanceSecret: secret }));
		} else if (parsed.kind === 'subscription.payment_failed') {
			runInBackground(emitSiteEvent(db, site.id, 'shop.subscription.payment_failed', eventData, { source: 'shop', instanceSecret: secret }));
		} else if (parsed.kind === 'subscription.canceled') {
			runInBackground(emitSiteEvent(db, site.id, 'shop.subscription.canceled', eventData, { source: 'shop', instanceSecret: secret }));
		}
	}

	return Response.json({ received: true });
};
