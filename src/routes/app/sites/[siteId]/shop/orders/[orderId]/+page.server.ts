/** LIGHTFRAME — Boutique > détail d'une commande. */
import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { shopAdmin } from '#lib/server/shop/admin.js';
import { getOrder, getShopSettings, orderLines, setOrderStatus } from '#lib/server/shop/store.js';
import { renewDownloads } from '#lib/server/shop/checkout.js';
import { notifyPaid } from '#lib/server/shop/notify.js';
import { m } from '#lib/paraglide/messages.js';

/** Changements de statut permis depuis l'administration. */
const NEXT: Record<string, string[]> = { pending: ['cancelled'], paid: ['shipped', 'refunded', 'cancelled'], shipped: ['refunded'], cancelled: [], refunded: [] };

export const load: PageServerLoad = async (event) => {
	const { site, db } = await shopAdmin(event, 'editor');
	const order = await getOrder(db, event.params.orderId);
	if (!order || order.site_id !== site.id) throw error(404, 'Commande introuvable');
	return {
		order: {
			id: order.id,
			number: order.number,
			email: order.email,
			name: order.name,
			address: JSON.parse(order.address || '{}') as Record<string, string>,
			lines: orderLines(order),
			subtotal: order.subtotal_cents,
			shipping: order.shipping_cents,
			vat: order.vat_cents,
			total: order.total_cents,
			currency: order.currency,
			provider: order.provider,
			providerRef: order.provider_ref,
			status: order.status,
			createdAt: order.created_at,
			paidAt: order.paid_at
		},
		next: NEXT[order.status] ?? []
	};
};

export const actions: Actions = {
	status: async (event) => {
		const { site, db } = await shopAdmin(event, 'editor');
		const order = await getOrder(db, event.params.orderId);
		if (!order || order.site_id !== site.id) throw error(404, 'Commande introuvable');
		const status = String((await event.request.formData()).get('status') ?? '');
		if (!(NEXT[order.status] ?? []).includes(status)) return fail(400, { message: m.common_invalid_request() });
		await setOrderStatus(db, site.id, order.id, status as 'shipped' | 'refunded' | 'cancelled');
		return { updated: true };
	},

	/** Nouvelle confirmation au client, avec de nouveaux liens de téléchargement (les anciens sont retirés). */
	resend: async (event) => {
		const { site, db } = await shopAdmin(event, 'editor');
		const order = await getOrder(db, event.params.orderId);
		if (!order || order.site_id !== site.id) throw error(404, 'Commande introuvable');
		if (order.status !== 'paid' && order.status !== 'shipped') return fail(400, { message: m.common_invalid_request() });
		await notifyPaid(site, await getShopSettings(db, site.id), await renewDownloads(db, order), event.url.origin, { customerOnly: true });
		return { resent: true };
	}
};
