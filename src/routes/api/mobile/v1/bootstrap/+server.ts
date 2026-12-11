/**
 * LIGHTFRAME — Mobile companion bootstrap endpoint.
 * GET /api/mobile/v1/bootstrap -> instance metadata, user profile, current device, accessible sites & capabilities
 */

import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerD1, getServerDb, hasD1 } from '#lib/db/server.js';
import { buildMobileBootstrap } from '#lib/server/mobile/bootstrap.js';
import { listMobileDevices, type MobileAuthenticatedUser } from '#lib/server/mobile/sessions.js';
import { securityDb } from '#lib/server/security/events.js';
import { isSiteInstance } from '#lib/server/site-loader.js';
import { installedVersion } from '#lib/server/updates.js';

export const GET: RequestHandler = async ({ locals, url }) => {
	const rawUser = locals.user as
		| {
				id?: string;
				email?: string;
				name?: string | null;
				username?: string | null;
				displayUsername?: string | null;
				twoFactorEnabled?: boolean | number | null;
				locale?: string | null;
		  }
		| undefined;
	if (!rawUser?.id || !rawUser.email) {
		throw error(401, 'Authentication required');
	}
	if (!hasD1()) {
		throw error(503, 'Database unavailable');
	}

	const user: MobileAuthenticatedUser = {
		id: rawUser.id,
		email: rawUser.email,
		name: rawUser.name ?? null,
		username: rawUser.username ?? null,
		displayUsername: rawUser.displayUsername ?? null,
		twoFactorEnabled: rawUser.twoFactorEnabled === true || rawUser.twoFactorEnabled === 1,
		locale: rawUser.locale ?? null
	};

	const authDb = securityDb();
	let currentDevice = null;
	if (authDb && locals.mobileDeviceId) {
		const devices = await listMobileDevices(authDb, user.id);
		currentDevice = devices.find((entry) => entry.id === locals.mobileDeviceId) ?? null;
	}

	const payload = await buildMobileBootstrap({
		cmsDb: getServerDb(),
		cmsD1: getServerD1(),
		user,
		device: currentDevice,
		origin: url.origin,
		instanceVersion: installedVersion(),
		monoSite: isSiteInstance()
	});

	return json(payload, {
		headers: { 'cache-control': 'no-store' }
	});
};
