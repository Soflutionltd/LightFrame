/**
 * LIGHTFRAME — Sous-pages d'un site servi à la racine (instance mono-site).
 * N'intercepte que les chemins non gérés par une route spécifique (app, api, sites…).
 */
import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { resolvePrimarySite, loadSiteAndPage, pathKeyFromParam } from '#lib/server/site-loader.js';
import { handleInquiry } from '#lib/server/inquiry-action.js';
import { resolvePreview } from '#lib/server/preview.js';
import { canServeStatic } from '#lib/server/static-page.js';

export const load: PageServerLoad = async (event) => {
	const { params, locals } = event;
	const site = await resolvePrimarySite();
	if (!site) throw error(404, 'Page introuvable');

	const preview = await resolvePreview(event, site.id);
	const pathKey = pathKeyFromParam(params.path);
	const data = await loadSiteAndPage(locals as { user?: unknown }, site, pathKey, event.url.origin, preview);
	locals.lfStatic = canServeStatic(data);
	return { mode: 'site' as const, ...data };
};

export const actions: Actions = {
	/** Formulaire InquiryForm posé sur n'importe quelle page (contact, artiste…). */
	inquiry: async ({ request, url, getClientAddress }) => {
		const site = await resolvePrimarySite();
		if (!site) throw error(404, 'Page introuvable');
		return handleInquiry({ request, url, site, clientAddress: getClientAddress() });
	}
};
