/**
 * LIGHTFRAME — Exchange a one-time pairing code for a long-lived Hub pull token & initial status.
 * POST /api/hub/v1/pair/exchange (server-to-server call from the agency Hub)
 */

import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerD1, getServerDb, hasD1 } from '#lib/db/server.js';
import { getEnvString } from '#lib/server/platform.js';
import { securityDb } from '#lib/server/security/events.js';
import { HUB_PROTOCOL_VERSION, type HubPairExchangeRequest, type HubPairExchangeResponse } from '#lib/hub/protocol.js';
import { exchangeHubPairing } from '#lib/server/hub/links.js';
import { buildHubSiteStatus } from '#lib/server/hub/status.js';

export const POST: RequestHandler = async ({ request, url }) => {
	if (!hasD1()) throw error(503, 'Database unavailable');
	const contentDb = getServerD1();
	if (!contentDb) throw error(503, 'Database unavailable');

	let body: Partial<HubPairExchangeRequest>;
	try {
		body = (await request.json()) as Partial<HubPairExchangeRequest>;
	} catch {
		throw error(400, 'Invalid JSON body');
	}

	const code = typeof body.code === 'string' ? body.code : '';
	const hubName = typeof body.hubName === 'string' ? body.hubName : 'LightFrame Hub';
	if (!code.trim()) throw error(400, 'Pairing code is required');

	const instanceSecret = getEnvString('BETTER_AUTH_SECRET') || null;
	const exchanged = await exchangeHubPairing(contentDb, {
		code,
		hubName,
		hubOrigin: typeof body.hubOrigin === 'string' ? body.hubOrigin : null,
		pushToken: typeof body.pushToken === 'string' ? body.pushToken : null,
		instanceSecret
	});

	if (exchanged.status === 'expired') throw error(410, 'Pairing code expired');
	if (exchanged.status === 'forbidden') throw error(403, 'Linked user no longer has admin access');
	if (exchanged.status !== 'ok') throw error(401, 'Invalid pairing code');

	const site = await getServerDb().getSite(exchanged.link.siteId);
	if (!site) throw error(404, 'Site not found');

	const status = await buildHubSiteStatus({
		contentDb,
		authDb: securityDb(),
		site,
		link: exchanged.link,
		origin: url.origin,
		effectiveRole: exchanged.effectiveRole
	});

	const response: HubPairExchangeResponse = {
		protocolVersion: HUB_PROTOCOL_VERSION,
		linkId: exchanged.link.id,
		siteId: site.id,
		siteName: site.name,
		siteSlug: site.slug,
		siteUrl: status.siteUrl,
		pullToken: exchanged.pullToken,
		allowSso: exchanged.link.allowSso,
		linkedRole: exchanged.effectiveRole,
		status
	};

	return json(response, { headers: { 'cache-control': 'no-store' } });
};
