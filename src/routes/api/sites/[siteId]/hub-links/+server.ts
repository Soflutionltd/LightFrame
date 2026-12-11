/**
 * LIGHTFRAME — List active agency Hub links for a site.
 * GET /api/sites/:siteId/hub-links (owner sees all links, admin sees their own)
 */

import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerD1, hasD1 } from '#lib/db/server.js';
import { securityDb } from '#lib/server/security/events.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { listSiteHubLinks } from '#lib/server/hub/links.js';

export const GET: RequestHandler = async ({ locals, params }) => {
	if (!hasD1()) throw error(503, 'Database unavailable');
	const { userId, role, site } = await requireSiteAccess({ locals }, params.siteId, 'admin');
	const contentDb = getServerD1();
	const authDb = securityDb();
	if (!contentDb || !authDb) throw error(503, 'Database unavailable');

	const links = await listSiteHubLinks(contentDb, authDb, {
		siteId: site.id,
		viewerUserId: userId,
		viewerRole: role
	});

	return json({ links }, { headers: { 'cache-control': 'no-store' } });
};
