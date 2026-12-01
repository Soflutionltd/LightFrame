import type { PageServerLoad } from './$types';
import { requireSiteAccess } from '#lib/server/site-access.js';

export const load: PageServerLoad = async (event) => {
	await requireSiteAccess(event, event.params.siteId, 'admin');
	return {};
};
