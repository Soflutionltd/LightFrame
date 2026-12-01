/** LIGHTFRAME — Boutique > Commandes. */
import type { PageServerLoad } from './$types';
import { shopAdmin } from '#lib/server/shop/admin.js';
import { listOrders } from '#lib/server/shop/store.js';

export const load: PageServerLoad = async (event) => {
	const { site, db } = await shopAdmin(event, 'editor');
	const orders = await listOrders(db, site.id);
	return {
		orders: orders.map((order) => ({ id: order.id, number: order.number, email: order.email, name: order.name, total: order.total_cents, currency: order.currency, status: order.status, provider: order.provider, createdAt: order.created_at }))
	};
};
