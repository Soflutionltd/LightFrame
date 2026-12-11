/**
 * LIGHTFRAME — Exchange a one-time pairing code for rotating mobile access & refresh tokens.
 * POST /api/mobile/v1/pair/exchange { code, deviceName?, platform?, appVersion? }
 */

import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { exchangePairing, MOBILE_API_VERSION } from '#lib/server/mobile/sessions.js';
import { runInBackground } from '#lib/server/platform.js';
import {
	LOCK_MINUTES,
	recordSecurityEvent,
	requestContext,
	securityDb
} from '#lib/server/security/events.js';

const MAX_EXCHANGE_FAILURES_PER_IP = 10;

const exchangeSchema = z.object({
	code: z.string().min(1).max(64),
	deviceName: z.string().max(80).optional(),
	platform: z.string().max(32).optional(),
	appVersion: z.string().max(32).optional()
});

export const POST: RequestHandler = async (event) => {
	const authDb = securityDb();
	if (!authDb) throw error(503, 'Database unavailable');

	const context = requestContext(event);
	if (context.ip) {
		const since = new Date(Date.now() - LOCK_MINUTES * 60_000).toISOString();
		const row = await authDb
			.prepare(
				`SELECT COUNT(*) AS failures
				 FROM security_events
				 WHERE ip = ? AND path = ? AND kind = 'login_failed' AND created_at >= ?`
			)
			.bind(context.ip, '/api/mobile/v1/pair/exchange', since)
			.first<{ failures: number }>()
			.catch(() => null);
		if ((row?.failures ?? 0) >= MAX_EXCHANGE_FAILURES_PER_IP) {
			return json(
				{ message: 'Too many pairing attempts. Please try again later.' },
				{ status: 429, headers: { 'cache-control': 'no-store' } }
			);
		}
	}

	const rawBody = await event.request.json().catch(() => null);
	const parsed = exchangeSchema.safeParse(rawBody);
	if (!parsed.success) {
		throw error(400, 'Invalid pairing payload');
	}

	const session = await exchangePairing(authDb, parsed.data);
	if (!session) {
		runInBackground(
			recordSecurityEvent(authDb, {
				kind: 'login_failed',
				context,
				detail: { source: 'mobile_pairing' }
			})
		);
		return json(
			{ message: 'Invalid or expired pairing code' },
			{ status: 401, headers: { 'cache-control': 'no-store' } }
		);
	}

	runInBackground(
		recordSecurityEvent(authDb, {
			kind: 'login_success',
			context,
			detail: {
				source: 'mobile_pairing',
				deviceId: session.device.id,
				platform: session.device.platform
			}
		})
	);

	return json(
		{
			apiVersion: MOBILE_API_VERSION,
			instanceOrigin: event.url.origin,
			...session
		},
		{ headers: { 'cache-control': 'no-store' } }
	);
};
