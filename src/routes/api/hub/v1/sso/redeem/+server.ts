/**
 * LIGHTFRAME — Redeem a 30-second single-use Hub SSO ticket and open a Better Auth web session.
 * GET /api/hub/v1/sso/redeem?ticket=lfhsso_...
 */

import { error, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerD1, hasD1 } from '#lib/db/server.js';
import { getAuth } from '#lib/server/auth-instance.js';
import { isSiteInstance } from '#lib/server/site-loader.js';
import { recordSecurityEvent, requestContext, securityDb } from '#lib/server/security/events.js';
import { redeemHubSsoTicket, signBetterAuthCookieValue } from '#lib/server/hub/links.js';

export const GET: RequestHandler = async ({ url, request, cookies }) => {
	if (!hasD1()) throw error(503, 'Database unavailable');
	const contentDb = getServerD1();
	if (!contentDb) throw error(503, 'Database unavailable');

	const ticket = url.searchParams.get('ticket') ?? '';
	if (!ticket) throw error(400, 'Missing SSO ticket');

	const redeemed = await redeemHubSsoTicket(contentDb, ticket);
	if (!redeemed) throw error(401, 'Invalid, expired or already used SSO ticket');

	const auth = getAuth(url.origin);
	if (!auth) throw error(503, 'Authentication unavailable');

	const ctx = await auth.$context;
	const created = await ctx.internalAdapter.createSession(redeemed.userId, false);
	if (!created?.token) throw error(500, 'Failed to establish session');

	const signedValue = await signBetterAuthCookieValue(created.token, ctx.secret);
	const cookieConfig = ctx.authCookies.sessionToken;
	const attrs = cookieConfig.attributes;
	const maxAge = ctx.sessionConfig?.expiresIn;

	cookies.set(cookieConfig.name, signedValue, {
		path: attrs.path ?? '/',
		httpOnly: attrs.httpOnly ?? true,
		secure: attrs.secure ?? url.protocol === 'https:',
		sameSite: (attrs.sameSite as 'lax' | 'strict' | 'none' | undefined) ?? 'lax',
		...(typeof maxAge === 'number' ? { maxAge } : {}),
		encode: (v) => encodeURIComponent(v)
	});

	const authDb = securityDb();
	if (authDb) {
		await recordSecurityEvent(authDb, {
			kind: 'login_success',
			context: requestContext({ request, url }),
			userId: redeemed.userId,
			siteId: redeemed.siteId,
			detail: { via: 'hub_sso', hubName: redeemed.hubName, role: redeemed.role }
		}).catch(() => {});
	}

	const destination = isSiteInstance() ? '/admin' : `/app/sites/${redeemed.siteId}`;
	throw redirect(303, destination);
};
