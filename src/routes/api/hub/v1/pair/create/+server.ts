/**
 * LIGHTFRAME — Create a 10-minute one-time pairing code to connect a site to an agency Hub.
 * POST /api/hub/v1/pair/create (requires web session with role >= admin on the site)
 */

import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerD1, hasD1 } from '#lib/db/server.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { createHubPairing } from '#lib/server/hub/links.js';

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!hasD1()) throw error(503, 'Database unavailable');
	if (locals.mobileDeviceId) {
		throw error(403, 'Hub pairing codes must be generated from a web session');
	}

	let body: { siteId?: unknown; hubLabel?: unknown; allowSso?: unknown };
	try {
		body = (await request.json()) as { siteId?: unknown; hubLabel?: unknown; allowSso?: unknown };
	} catch {
		throw error(400, 'Invalid JSON body');
	}

	const siteId = typeof body.siteId === 'string' ? body.siteId.trim() : '';
	if (!siteId) throw error(400, 'siteId is required');

	const { userId } = await requireSiteAccess({ locals }, siteId, 'admin');
	const db = getServerD1();
	if (!db) throw error(503, 'Database unavailable');

	const pairing = await createHubPairing(db, {
		siteId,
		userId,
		hubLabel: typeof body.hubLabel === 'string' ? body.hubLabel : '',
		allowSso: body.allowSso !== false
	});

	return json(pairing, { headers: { 'cache-control': 'no-store' } });
};
