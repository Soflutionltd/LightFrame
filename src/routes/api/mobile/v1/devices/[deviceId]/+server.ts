/**
 * LIGHTFRAME — Revoke a connected mobile device by ID.
 * DELETE /api/mobile/v1/devices/:deviceId
 */

import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { revokeMobileDevice } from '#lib/server/mobile/sessions.js';
import { runInBackground } from '#lib/server/platform.js';
import { recordSecurityEvent, requestContext, securityDb } from '#lib/server/security/events.js';

export const DELETE: RequestHandler = async (event) => {
	const user = event.locals.user as { id?: string } | undefined;
	if (!user?.id) throw error(401, 'Authentication required');

	const deviceId = event.params.deviceId?.trim();
	if (!deviceId) throw error(400, 'Device ID required');

	const authDb = securityDb();
	if (!authDb) throw error(503, 'Database unavailable');

	const revoked = await revokeMobileDevice(authDb, user.id, deviceId);
	if (!revoked) throw error(404, 'Device not found');

	runInBackground(
		recordSecurityEvent(authDb, {
			kind: 'sessions_revoked',
			context: requestContext(event),
			userId: user.id,
			detail: { source: 'mobile_device_revoked', deviceId }
		})
	);

	return json({ ok: true, revokedId: deviceId }, { headers: { 'cache-control': 'no-store' } });
};
