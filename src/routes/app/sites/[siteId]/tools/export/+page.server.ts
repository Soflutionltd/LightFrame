import type { PageServerLoad } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { EXPORT_SECTIONS, countExportSections } from '#lib/server/site-export.js';

export const load: PageServerLoad = async (event) => {
	await requireSiteAccess(event, event.params.siteId, 'admin');
	const db = getServerD1();
	const counts = db ? await countExportSections(db, event.params.siteId) : null;
	return { sections: EXPORT_SECTIONS, counts };
};
