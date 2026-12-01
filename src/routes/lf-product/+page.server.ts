/**
 * LIGHTFRAME - Vitrine produit, servie à la racine d'une instance sans site (hook `reroute`).
 * Une instance de site ne la sert jamais ; son adresse interne renvoie à la racine.
 */
import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { isSiteInstance } from '#lib/server/site-loader.js';
import { PRODUCT_LANDING_ROUTE } from '#lib/utils/product-landing.js';

export const load: PageServerLoad = ({ url }) => {
	if (isSiteInstance()) error(404, 'Page introuvable');
	if (url.pathname === PRODUCT_LANDING_ROUTE || url.pathname.startsWith(`${PRODUCT_LANDING_ROUTE}/`)) redirect(308, '/');
};
