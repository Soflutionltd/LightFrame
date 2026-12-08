import type { LayoutServerLoad } from './$types';
import { isSiteInstance, resolveAdminPrimarySite } from '#lib/server/site-loader.js';

/** Flags instance mono-site pour le chrome admin (pas de « All sites »). */
export const load: LayoutServerLoad = async ({ locals }) => {
	const monoSite = isSiteInstance();
	if (!monoSite) {
		return { monoSite: false, primarySite: null as null };
	}
	// L'identifiant du site ne part pas vers une personne non connectée.
	const site = locals.user ? await resolveAdminPrimarySite() : null;
	return {
		monoSite: true,
		primarySite: site
			? { id: site.id, name: site.name, slug: site.slug }
			: null
	};
};
