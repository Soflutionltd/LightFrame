/**
 * LIGHTFRAME — Sites qu'un compte peut ouvrir à ses assistants IA : ceux de cette instance où il a un rôle.
 */
import { getServerDb } from '#lib/db/server.js';
import { getSiteRole, type SiteRole } from '#lib/server/site-access.js';
import { isSiteInstance, resolveAdminPrimarySite } from '#lib/server/site-loader.js';
import type { Site } from '#lib/types/index.js';

export async function listSitesWithRole(userId: string): Promise<Array<{ site: Site; role: SiteRole }>> {
	const candidates = isSiteInstance() ? [await resolveAdminPrimarySite()] : await getServerDb().getSites(userId);
	const sites: Array<{ site: Site; role: SiteRole }> = [];
	for (const site of candidates) {
		if (!site) continue;
		const role = await getSiteRole(site, userId);
		if (role) sites.push({ site, role });
	}
	return sites;
}
