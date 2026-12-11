import type { PageServerLoad } from './$types';
import { getServerD1, hasD1 } from '#lib/db/server.js';
import { getSiteAiSettings } from '#lib/server/ai-chat/settings.js';
import { requireSiteAccess } from '#lib/server/site-access.js';

export const load: PageServerLoad = async (event) => {
	await requireSiteAccess(event, event.params.siteId, 'admin');
	const db = getServerD1();
	const aiSettings = db ? await getSiteAiSettings(db, event.params.siteId).catch(() => null) : null;
	return {
		writable: hasD1(),
		aiSettings
	};
};
