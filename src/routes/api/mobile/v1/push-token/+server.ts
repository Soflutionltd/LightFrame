/**
 * LIGHTFRAME — Register or update push token & alert preferences for the current mobile device.
 * PUT /api/mobile/v1/push-token { pushToken: string | null, pushPrefs?: { forms?, orders?, aiApprovals?, alerts? } }
 */

import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { updateMobilePushToken } from '#lib/server/mobile/sessions.js';
import { securityDb } from '#lib/server/security/events.js';

const pushTokenSchema = z.object({
	pushToken: z.string().max(512).nullable(),
	pushPrefs: z
		.object({
			forms: z.boolean().optional(),
			orders: z.boolean().optional(),
			aiApprovals: z.boolean().optional(),
			alerts: z.boolean().optional()
		})
		.optional()
});

export const PUT: RequestHandler = async ({ locals, request }) => {
	const user = locals.user as { id?: string } | undefined;
	const deviceId = locals.mobileDeviceId;
	if (!user?.id || !deviceId) {
		throw error(401, 'Mobile authentication required');
	}

	const authDb = securityDb();
	if (!authDb) throw error(503, 'Database unavailable');

	const rawBody = await request.json().catch(() => null);
	const parsed = pushTokenSchema.safeParse(rawBody);
	if (!parsed.success) {
		throw error(400, 'Invalid push token payload');
	}

	const device = await updateMobilePushToken(authDb, user.id, deviceId, parsed.data);
	if (!device) throw error(404, 'Device session not found');

	return json({ device }, { headers: { 'cache-control': 'no-store' } });
};
