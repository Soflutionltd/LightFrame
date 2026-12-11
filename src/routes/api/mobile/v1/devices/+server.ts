/**
 * LIGHTFRAME — List active mobile companion devices for the authenticated account.
 * GET /api/mobile/v1/devices
 */

import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { listMobileDevices } from '#lib/server/mobile/sessions.js';
import { securityDb } from '#lib/server/security/events.js';

export const GET: RequestHandler = async ({ locals }) => {
	const user = locals.user as { id?: string } | undefined;
	if (!user?.id) throw error(401, 'Authentication required');

	const authDb = securityDb();
	if (!authDb) throw error(503, 'Database unavailable');

	const devices = await listMobileDevices(authDb, user.id);
	return json(
		{
			currentDeviceId: locals.mobileDeviceId ?? null,
			devices
		},
		{ headers: { 'cache-control': 'no-store' } }
	);
};
