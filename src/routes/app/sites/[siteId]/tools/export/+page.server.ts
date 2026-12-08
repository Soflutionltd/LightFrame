import type { PageServerLoad } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { countExportSections } from '#lib/server/site-export.js';
import { extensionExportSections } from '#lib/extensions/server.js';

export const load: PageServerLoad = async (event) => {
	const { site } = await requireSiteAccess(event, event.params.siteId, 'admin');
	const db = getServerD1();
	const sections = extensionExportSections(site.extensions);
	const counts = db ? await countExportSections(db, event.params.siteId) : null;
	return { sections, counts };
};
