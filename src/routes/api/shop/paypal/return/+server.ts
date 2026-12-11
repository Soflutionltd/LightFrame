/**
 * LIGHTFRAME — GET /api/shop/paypal/return?order=…&token=… : retour de PayPal après approbation.
 * Le paiement est capturé ici ; la commande n'est validée que si PayPal le confirme, puis
 * l'événement `shop.order.paid` est émis sur le bus d'événements du site.
 */
import { error, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getEnvString, runInBackground } from '#lib/server/platform.js';
import { capturePaypal, markPaid } from '#lib/server/shop/checkout.js';
import { notifyPaid } from '#lib/server/shop/notify.js';
import { shopContext } from '#lib/server/shop/public.js';
import { getOrder, providerKeys } from '#lib/server/shop/store.js';
import { emitSiteEvent } from '#lib/server/site-events.js';
import { orderPath } from '#lib/utils/shop.js';

export const GET: RequestHandler = async ({ url }) => {
	const { site, db, settings } = await shopContext();
	const order = await getOrder(db, url.searchParams.get('order') ?? '');
	const token = url.searchParams.get('token') ?? '';
	if (!order || order.site_id !== site.id || order.provider !== 'paypal' || !token || order.provider_ref !== token) throw error(404, 'Commande introuvable');
	if (order.status === 'pending') {
		const secret = getEnvString('BETTER_AUTH_SECRET');
		const details = await capturePaypal(await providerKeys(db, site.id, secret), token).catch((err) => {
			console.error('[shop] capture PayPal impossible', err);
			return null;
		});
		if (details) {
			const paid = await markPaid(db, order.id, details);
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
		}
	}
	throw redirect(303, orderPath(order.id, order.access_key));
};
