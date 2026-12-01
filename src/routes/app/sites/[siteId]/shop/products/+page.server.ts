/** LIGHTFRAME — Boutique > Produits. */
import type { PageServerLoad } from './$types';
import { shopAdmin } from '#lib/server/shop/admin.js';
import { getShopSettings, listProducts, toPublicProduct } from '#lib/server/shop/store.js';

export const load: PageServerLoad = async (event) => {
	const { site, db } = await shopAdmin(event, 'editor');
	const rows = await listProducts(db, site.id, false);
	return {
		products: rows.map((row) => ({ ...toPublicProduct(row), status: row.status, hasFile: Boolean(row.file_key) })),
		currency: (await getShopSettings(db, site.id)).currency
	};
};
