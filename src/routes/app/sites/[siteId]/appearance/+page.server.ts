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
	const db = writable ? getServerDb() : null;
	const site = db ? await db.getSite(params.siteId) : null;
	const templateParts = db ? await db.getTemplateParts(params.siteId) : [];
	return {
		siteId: params.siteId,
		siteName: site?.name ?? '',
		globalStyles: site?.global_styles ?? {},
		templateParts,
		writable,
		canEdit: writable && siteRole !== null && roleAtLeast(siteRole, 'admin')
	};
};
