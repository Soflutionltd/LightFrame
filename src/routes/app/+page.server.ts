/**
 * LIGHTFRAME — Dashboard (load serveur)
 * - Instance mono-site (SITE_SLUG / SITE_MODE) → redirect CMS du site
 * - Produit multi-sites : liste via D1 ; premier lancement → /setup
 */

import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import { isSiteInstance, resolveAdminPrimarySite } from '#lib/server/site-loader.js';
import type { Site } from '#lib/types/index.js';

export const load: PageServerLoad = async ({ locals }) => {
	const user = (locals as { user?: { id?: string } }).user;

	if (isSiteInstance()) {
		const primary = await resolveAdminPrimarySite();
		if (primary) throw redirect(307, `/app/sites/${primary.id}`);
		if (hasD1() && user?.id) throw redirect(307, '/setup');
		return { sites: [] as Site[], source: 'none' as const };
	}

	if (hasD1() && user?.id) {
		const sites = await getServerDb()
			.getSites(user.id)
			.catch(() => [] as Site[]);
		if (sites.length === 0) throw redirect(307, '/setup');
		return { sites, source: 'd1' as const };
	}

	return { sites: [] as Site[], source: 'none' as const };
};
