/**
 * LIGHTFRAME — Create a one-time 5-minute pairing code + QR URI for LightFrame Mobile.
 * POST /api/mobile/v1/pair/create (requires authenticated web session with 2FA satisfied)
 */

import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createPairing } from '#lib/server/mobile/sessions.js';
import { securityDb } from '#lib/server/security/events.js';

export const POST: RequestHandler = async ({ locals, url }) => {
	const user = locals.user as { id?: string } | undefined;
	if (!user?.id) throw error(401, 'Authentication required');
	if (locals.mobileDeviceId) {
		throw error(403, 'Pairing codes must be generated from a web session');
	}

	const authDb = securityDb();
	if (!authDb) throw error(503, 'Database unavailable');

	const pairing = await createPairing(authDb, user.id, url.origin);
	return json(pairing, {
		headers: { 'cache-control': 'no-store' }
	});
};
