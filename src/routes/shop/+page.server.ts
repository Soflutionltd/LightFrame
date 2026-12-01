/** LIGHTFRAME — Boutique : liste des produits en vente. */
import type { PageServerLoad } from './$types';
import { loadSitePage, siteImages } from '#lib/server/site-loader.js';
import { requestLang } from '#lib/server/content-i18n/public.js';
import { pageInstead, shopContextOrNull, shopPage } from '#lib/server/shop/public.js';
import { listProducts, toPublicProduct } from '#lib/server/shop/store.js';
import { publicText } from '#lib/content-i18n/public-text.js';
import { SHOP_PATH } from '#lib/utils/shop.js';

export const load: PageServerLoad = async (event) => {
	const context = await shopContextOrNull();
	if (!context) return pageInstead(event, 'shop');
	const { site, db, settings } = context;
	const pl = requestLang(site, event.locals);
	const data = await loadSitePage(event.locals, site, shopPage(site, 'shop-index', publicText(pl.lang, 'shop'), 'shop'), event.url.origin, { preview: false, synthetic: true, mainPath: SHOP_PATH });
	const products = (await listProducts(db, site.id, true)).map(toPublicProduct);
	const images = { ...data.images, ...(await siteImages(site.id, products)) };
	return { ...data, images, editable: false, products, currency: settings.currency };
};
