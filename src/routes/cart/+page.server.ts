/** LIGHTFRAME — Panier (jamais indexé). */
import type { PageServerLoad } from './$types';
import { loadSitePage } from '#lib/server/site-loader.js';
import { requestLang } from '#lib/server/content-i18n/public.js';
import { pageInstead, shopContextOrNull, shopPage } from '#lib/server/shop/public.js';
import { publicText } from '#lib/content-i18n/public-text.js';
import { CART_PATH } from '#lib/utils/shop.js';

export const load: PageServerLoad = async (event) => {
	const context = await shopContextOrNull();
	if (!context) return pageInstead(event, 'cart');
	const { site } = context;
	const pl = requestLang(site, event.locals);
	const data = await loadSitePage(event.locals, site, shopPage(site, 'cart', publicText(pl.lang, 'cart'), 'cart', true), event.url.origin, { preview: false, synthetic: true, mainPath: CART_PATH });
	return { ...data, editable: false };
};
