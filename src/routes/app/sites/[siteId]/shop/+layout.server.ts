import type { LayoutServerLoad } from './$types';
import { assertShopExtension } from '#lib/extensions/shop/admin/layout-guard.js';

/** Écrans de l'extension Boutique : introuvables si elle n'est pas active sur le site. */
export const load: LayoutServerLoad = async ({ parent }) => {
	const { extensions } = await parent();
	assertShopExtension(extensions);
	return {};
};
