/**
 * LIGHTFRAME — Apparence > Thèmes (load serveur)
 * Styles en brouillon du site et droit de les changer (rôle administrateur, comme PUT /api/sites/:siteId).
 */

import type { PageServerLoad } from './$types';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import { roleAtLeast } from '#lib/server/site-access.js';

export const load: PageServerLoad = async ({ params, parent }) => {
	const { siteRole } = await parent();
	const writable = hasD1();
	const site = writable ? await getServerDb().getSite(params.siteId) : null;
	return {
		siteId: params.siteId,
		globalStyles: site?.global_styles ?? {},
		writable,
		canEdit: writable && siteRole !== null && roleAtLeast(siteRole, 'admin')
	};
};
