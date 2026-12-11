/**
 * LIGHTFRAME — On-demand status snapshot requested by a connected agency Hub.
 * GET /api/hub/v1/status (Authorization: Bearer lfh_...)
 */

import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerD1, getServerDb, hasD1 } from '#lib/db/server.js';
import { securityDb } from '#lib/server/security/events.js';
import { authenticateHubToken, extractHubBearer } from '#lib/server/hub/links.js';
import { buildHubSiteStatus } from '#lib/server/hub/status.js';

export const GET: RequestHandler = async ({ request, url }) => {
	if (!hasD1()) throw error(503, 'Database unavailable');
	const contentDb = getServerD1();
	if (!contentDb) throw error(503, 'Database unavailable');

	const token = extractHubBearer(request);
	if (!token) throw error(401, 'Missing Hub bearer token');

	const authenticated = await authenticateHubToken(contentDb, token);
	if (!authenticated) throw error(401, 'Invalid or revoked Hub token');

	const site = await getServerDb().getSite(authenticated.link.siteId);
	if (!site) throw error(404, 'Site not found');

	const status = await buildHubSiteStatus({
		contentDb,
		authDb: securityDb(),
		site,
		link: authenticated.link,
		origin: url.origin,
		effectiveRole: authenticated.effectiveRole
	});

	return json(status, { headers: { 'cache-control': 'no-store' } });
};
