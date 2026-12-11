/**
 * LIGHTFRAME — Issue a 30-second single-use SSO ticket for one-click admin login from a Hub.
 * POST /api/hub/v1/sso (Authorization: Bearer lfh_...)
 */

import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerD1, hasD1 } from '#lib/db/server.js';
import { HUB_PROTOCOL_VERSION, type HubSsoResponse } from '#lib/hub/protocol.js';
import { authenticateHubToken, createHubSsoTicket, extractHubBearer } from '#lib/server/hub/links.js';

export const POST: RequestHandler = async ({ request, url }) => {
	if (!hasD1()) throw error(503, 'Database unavailable');
	const contentDb = getServerD1();
	if (!contentDb) throw error(503, 'Database unavailable');

	const token = extractHubBearer(request);
	if (!token) throw error(401, 'Missing Hub bearer token');

	const authenticated = await authenticateHubToken(contentDb, token);
	if (!authenticated) throw error(401, 'Invalid or revoked Hub token');

	const issued = await createHubSsoTicket(contentDb, { link: authenticated.link });
	if (!issued) {
		throw error(403, 'One-click SSO is disabled for this Hub link');
	}

	const redeemUrl = `${url.origin}/api/hub/v1/sso/redeem?ticket=${encodeURIComponent(issued.ticket)}`;
	const payload: HubSsoResponse = {
		protocolVersion: HUB_PROTOCOL_VERSION,
		redeemUrl,
		expiresAt: issued.expiresAt
	};

	return json(payload, { headers: { 'cache-control': 'no-store' } });
};
