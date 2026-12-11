/**
 * LIGHTFRAME — Hourly push heartbeats to connected agency Hubs.
 * Called solely by the Worker's `scheduled` trigger (`scripts/worker/cron-plan.js`).
 */

import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerD1, getServerDb, hasD1 } from '#lib/db/server.js';
import { getEnvString } from '#lib/server/platform.js';
import { isCronRequest } from '#lib/server/security/cron.js';
import { securityDb } from '#lib/server/security/events.js';
import { pushHubHeartbeats } from '#lib/server/hub/status.js';

export const POST: RequestHandler = async ({ request, url }) => {
	if (!(await isCronRequest(request))) error(404, 'Not found');
	if (!hasD1()) return json({ skipped: 'no_db' });

	const contentDb = getServerD1();
	if (!contentDb) return json({ skipped: 'no_db' });

	const instanceSecret = getEnvString('BETTER_AUTH_SECRET');
	const savedOriginRow = await contentDb
		.prepare('SELECT value FROM instance_settings WHERE key = ?1')
		.bind('public_origin')
		.first<{ value: string }>()
		.catch(() => null);
	const publicOrigin = savedOriginRow?.value?.trim() || url.origin;

	const report = await pushHubHeartbeats({
		contentDb,
		authDb: securityDb(),
		getSite: (siteId) => getServerDb().getSite(siteId),
		instanceSecret,
		publicOrigin
	});

	return json(report);
};
