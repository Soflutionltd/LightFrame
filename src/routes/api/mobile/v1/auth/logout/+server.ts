/**
 * LIGHTFRAME — Sign out the current mobile device session.
 * POST /api/mobile/v1/auth/logout
 */

import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { revokeMobileDevice } from '#lib/server/mobile/sessions.js';
import { runInBackground } from '#lib/server/platform.js';
import { recordSecurityEvent, requestContext, securityDb } from '#lib/server/security/events.js';

export const POST: RequestHandler = async (event) => {
	const user = event.locals.user as { id?: string } | undefined;
	const deviceId = event.locals.mobileDeviceId;
	if (!user?.id || !deviceId) {
		throw error(401, 'Mobile authentication required');
	}

	const authDb = securityDb();
	if (!authDb) throw error(503, 'Database unavailable');

	await revokeMobileDevice(authDb, user.id, deviceId);
	runInBackground(
		recordSecurityEvent(authDb, {
			kind: 'sessions_revoked',
			context: requestContext(event),
			userId: user.id,
			detail: { source: 'mobile_logout', deviceId }
		})
	);

	return json({ ok: true }, { headers: { 'cache-control': 'no-store' } });
};
