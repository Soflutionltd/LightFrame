/** LIGHTFRAME — Fiche d'un produit. */
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { loadSitePage, siteImages } from '#lib/server/site-loader.js';
import { pageInstead, shopContextOrNull, shopPage } from '#lib/server/shop/public.js';
import { getProductBySlug, toPublicProduct } from '#lib/server/shop/store.js';
import { productPath } from '#lib/utils/shop.js';

export const load: PageServerLoad = async (event) => {
	const context = await shopContextOrNull();
	if (!context) return pageInstead(event, `shop/${event.params.slug}`);
	const { site, db, settings } = context;
	const row = await getProductBySlug(db, site.id, event.params.slug, true);
	if (!row) throw error(404, 'Page introuvable');
	const product = toPublicProduct(row);
	const page = shopPage(site, `product-${product.id}`, product.title, `shop/${product.slug}`);
	page.seo = { ...page.seo, description: product.description.slice(0, 160), image: product.images[0] };
	const data = await loadSitePage(event.locals, site, page, event.url.origin, { preview: false, synthetic: true, mainPath: productPath(product.slug) });
	const images = { ...data.images, ...(await siteImages(site.id, product)) };
	return { ...data, images, editable: false, product, currency: settings.currency };
};
