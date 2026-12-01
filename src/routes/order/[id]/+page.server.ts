/** LIGHTFRAME — Page d'une commande, ouverte par sa clé (?k=), jamais indexée. */
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { loadSitePage } from '#lib/server/site-loader.js';
import { requestLang } from '#lib/server/content-i18n/public.js';
import { pageInstead, shopContextOrNull, shopPage } from '#lib/server/shop/public.js';
import { getOrder, orderLines } from '#lib/server/shop/store.js';
import { publicText } from '#lib/content-i18n/public-text.js';

export const load: PageServerLoad = async (event) => {
	const context = await shopContextOrNull();
	if (!context) return pageInstead(event, `order/${event.params.id}`);
	const { site, db } = context;
	const order = await getOrder(db, event.params.id);
	const key = event.url.searchParams.get('k') ?? '';
	if (!order || order.site_id !== site.id || key.length < 20 || key !== order.access_key) throw error(404, 'Page introuvable');
	const pl = requestLang(site, event.locals);
	event.setHeaders({ 'cache-control': 'private, no-store' });
	const title = publicText(pl.lang, 'orderTitle', { number: order.number });
	const data = await loadSitePage(event.locals, site, shopPage(site, `order-${order.id}`, title, 'order', true), event.url.origin, { preview: false, synthetic: true, mainPath: `/order/${order.id}` });
	const lines = orderLines(order);
	return {
		...data,
		editable: false,
		order: {
			number: order.number,
			status: order.status,
			lines,
			subtotalCents: order.subtotal_cents,
			shippingCents: order.shipping_cents,
			vatCents: order.vat_cents,
			totalCents: order.total_cents,
			currency: order.currency,
			hasDownloads: lines.some((line) => line.kind === 'digital')
		}
	};
};
