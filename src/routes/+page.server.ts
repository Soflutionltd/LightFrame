/**
 * LIGHTFRAME — Racine.
 *   - Instance site (SITE_SLUG / SITE_MODE) → page d'accueil du site, à la racine.
 *     Tant qu'aucun site n'existe → onboarding (/setup), façon WordPress.
 *   - Instance produit (par défaut)        → vitrine, servie par sa propre route (`/lf-product`) :
 *     le hook `reroute` y envoie la racine avant d'arriver ici.
 */
import { error, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { resolvePrimarySite, loadSiteAndPage, isSiteInstance } from '#lib/server/site-loader.js';
import { resolvePreview } from '#lib/server/preview.js';
import { handleInquiry } from '#lib/server/inquiry-action.js';
import { canServeStatic } from '#lib/server/static-page.js';

export const load: PageServerLoad = async (event) => {
	const { locals } = event;
	const site = await resolvePrimarySite();
	if (site) {
		const preview = await resolvePreview(event, site.id);
		const data = await loadSiteAndPage(locals as { user?: unknown }, site, '', event.url.origin, preview);
		locals.lfStatic = canServeStatic(data);
		return data;
	}

	// Instance dédiée à un site mais pas encore initialisée → premier lancement.
	if (isSiteInstance()) throw redirect(302, '/setup');

	// Instance produit dont le hook `reroute` n'a pas pu lire le mode.
	throw error(503, 'Vitrine indisponible, réessayez dans un instant');
};

export const actions: Actions = {
	/** Formulaire InquiryForm posé sur la page d'accueil du site. */
	inquiry: async ({ request, url, getClientAddress }) => {
		const site = await resolvePrimarySite();
		if (!site) throw error(404, 'Page introuvable');
		return handleInquiry({ request, url, site, clientAddress: getClientAddress() });
	}
};
