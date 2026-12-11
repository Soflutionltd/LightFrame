/**
 * LIGHTFRAME — Rotate mobile access and refresh tokens.
 * POST /api/mobile/v1/auth/refresh { refreshToken }
 */

import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { refreshMobileSession } from '#lib/server/mobile/sessions.js';
import { runInBackground } from '#lib/server/platform.js';
import { recordSecurityEvent, requestContext, securityDb } from '#lib/server/security/events.js';

const refreshSchema = z.object({
	refreshToken: z.string().min(10).max(256)
});

export const POST: RequestHandler = async (event) => {
	const authDb = securityDb();
	if (!authDb) throw error(503, 'Database unavailable');

	const rawBody = await event.request.json().catch(() => null);
	const parsed = refreshSchema.safeParse(rawBody);
	if (!parsed.success) {
		throw error(400, 'Invalid refresh payload');
	}

	const result = await refreshMobileSession(authDb, parsed.data.refreshToken);
	if (result.status === 'reuse_detected') {
		runInBackground(
			recordSecurityEvent(authDb, {
				kind: 'sessions_revoked',
				context: requestContext(event),
				userId: result.userId,
				detail: {
					reason: 'mobile_refresh_reuse_detected',
					deviceId: result.deviceId
				}
			})
		);
		return json(
			{ message: 'Session revoked due to token reuse' },
			{ status: 401, headers: { 'cache-control': 'no-store' } }
		);
	}

	if (result.status !== 'ok') {
		return json(
			{ message: result.status === 'expired' ? 'Refresh token expired' : 'Invalid refresh token' },
			{ status: 401, headers: { 'cache-control': 'no-store' } }
		);
	}

	return json(result.tokens, {
		headers: { 'cache-control': 'no-store' }
	});
};
