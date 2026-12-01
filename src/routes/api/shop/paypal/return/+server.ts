/**
 * LIGHTFRAME — GET /api/shop/paypal/return?order=…&token=… : retour de PayPal après approbation.
 * Le paiement est capturé ici ; la commande n'est validée que si PayPal le confirme.
 */
import { env, waitUntil } from 'cloudflare:workers';
import { error, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { capturePaypal, markPaid } from '#lib/server/shop/checkout.js';
import { notifyPaid } from '#lib/server/shop/notify.js';
import { shopContext } from '#lib/server/shop/public.js';
import { getOrder, providerKeys } from '#lib/server/shop/store.js';
import { orderPath } from '#lib/utils/shop.js';

export const GET: RequestHandler = async ({ url }) => {
	const { site, db, settings } = await shopContext();
	const order = await getOrder(db, url.searchParams.get('order') ?? '');
	const token = url.searchParams.get('token') ?? '';
	if (!order || order.site_id !== site.id || order.provider !== 'paypal' || !token || order.provider_ref !== token) throw error(404, 'Commande introuvable');
	if (order.status === 'pending') {
		const secret = typeof env.BETTER_AUTH_SECRET === 'string' ? env.BETTER_AUTH_SECRET : '';
		const details = await capturePaypal(await providerKeys(db, site.id, secret), token).catch((err) => {
			console.error('[shop] capture PayPal impossible', err);
			return null;
		});
		if (details) {
			const paid = await markPaid(db, order.id, details);
			if (paid) waitUntil(notifyPaid(site, settings, paid, url.origin));
		}
	}
	throw redirect(303, orderPath(order.id, order.access_key));
};
