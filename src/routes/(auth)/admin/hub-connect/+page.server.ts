/**
 * LIGHTFRAME — Consent page for 1-click Hub connection (`/admin/hub-connect`).
 *
 * Flow (WordPress.com / Jetpack style):
 * 1. Hub sends the admin here with `?hub_origin=...&hub_name=...&state=...`.
 * 2. Request is stored in a short-lived HttpOnly cookie so it survives sign-in and 2FA.
 * 3. Once signed in with 2FA, the admin confirms the requesting Hub and chooses the site.
 * 4. Approval mints a standard one-time pairing code and redirects back to the Hub callback.
 *    Passwords and 2FA secrets never leave this site.
 */
import { error, fail, redirect, type Cookies } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { createHubPairing, sanitizeHubOrigin, resolveSiteRole } from '#lib/server/hub/links.js';
import { listSitesWithRole } from '#lib/server/mcp/assistant-sites.js';
import { isSiteInstance } from '#lib/server/site-loader.js';
import { roleAtLeast } from '#lib/utils/site-roles.js';

const CONNECT_COOKIE = 'lf_hub_connect';
const CONNECT_COOKIE_TTL_SECONDS = 600;
const STATE_RE = /^[A-Za-z0-9_-]{16,128}$/;

interface PendingHubConnect {
	hubOrigin: string;
	hubName: string;
	state: string;
}

function parsePendingFromQuery(url: URL): PendingHubConnect | null {
	const hubOrigin = sanitizeHubOrigin(url.searchParams.get('hub_origin') ?? '');
	const state = (url.searchParams.get('state') ?? '').trim();
	if (!hubOrigin || !STATE_RE.test(state)) return null;
	const hubName = (url.searchParams.get('hub_name') ?? '').trim().slice(0, 80) || new URL(hubOrigin).host;
	return { hubOrigin, hubName, state };
}

function readPendingFromCookie(cookies: Cookies): PendingHubConnect | null {
	const raw = cookies.get(CONNECT_COOKIE);
	if (!raw) return null;
	try {
		const parsed = JSON.parse(raw) as Partial<PendingHubConnect>;
		const hubOrigin = sanitizeHubOrigin(parsed.hubOrigin ?? '');
		const state = typeof parsed.state === 'string' ? parsed.state.trim() : '';
		if (!hubOrigin || !STATE_RE.test(state)) return null;
		const hubName = typeof parsed.hubName === 'string' && parsed.hubName.trim() ? parsed.hubName.trim().slice(0, 80) : new URL(hubOrigin).host;
		return { hubOrigin, hubName, state };
	} catch {
		return null;
	}
}

function savePendingCookie(cookies: Cookies, url: URL, pending: PendingHubConnect): void {
	cookies.set(CONNECT_COOKIE, JSON.stringify(pending), {
		path: '/admin/hub-connect',
		httpOnly: true,
		sameSite: 'lax',
		secure: url.protocol === 'https:',
		maxAge: CONNECT_COOKIE_TTL_SECONDS
	});
}

function clearPendingCookie(cookies: Cookies): void {
	cookies.delete(CONNECT_COOKIE, { path: '/admin/hub-connect' });
}

export const load: PageServerLoad = async ({ locals, url, cookies }) => {
	const fromQuery = parsePendingFromQuery(url);
	if (fromQuery) {
		savePendingCookie(cookies, url, fromQuery);
	}
	const pending = fromQuery ?? readPendingFromCookie(cookies);

	const user = locals.user as { id?: string; email?: string; twoFactorEnabled?: boolean | null } | undefined;
	if (!user?.id) {
		const loginPath = isSiteInstance() ? '/admin/login' : '/login';
		throw redirect(303, `${loginPath}?next=${encodeURIComponent('/admin/hub-connect')}`);
	}
	if (user.twoFactorEnabled !== true) {
		throw redirect(303, `/admin/2fa-setup?next=${encodeURIComponent('/admin/hub-connect')}`);
	}

	if (!pending) {
		return {
			valid: false as const,
			userEmail: user.email ?? '',
			hubName: '',
			hubHost: '',
			sites: [] as Array<{ id: string; name: string }>
		};
	}

	const allSites = await listSitesWithRole(user.id);
	const adminSites = allSites
		.filter(({ role }) => roleAtLeast(role, 'admin'))
		.map(({ site }) => ({ id: site.id, name: site.name }));

	return {
		valid: true as const,
		userEmail: user.email ?? '',
		hubName: pending.hubName,
		hubHost: new URL(pending.hubOrigin).host,
		sites: adminSites
	};
};

export const actions: Actions = {
	approve: async ({ locals, request, url, cookies }) => {
		const user = locals.user as { id?: string; twoFactorEnabled?: boolean | null } | undefined;
		if (!user?.id || user.twoFactorEnabled !== true) throw error(401, 'Unauthorized');

		const pending = readPendingFromCookie(cookies);
		if (!pending) return fail(400, { invalid: true });

		const d1 = getServerD1();
		if (!d1) throw error(503, 'Database unavailable');

		const form = await request.formData();
		const siteId = String(form.get('siteId') ?? '').trim();
		const allowSso = form.get('allowSso') !== 'off';
		if (!siteId) return fail(400, { missingSite: true });

		const role = await resolveSiteRole(d1, siteId, user.id);
		if (!role || !roleAtLeast(role, 'admin')) throw error(403, 'Forbidden');

		const pairing = await createHubPairing(d1, {
			siteId,
			userId: user.id,
			hubLabel: pending.hubName,
			allowSso
		});

		clearPendingCookie(cookies);

		const callbackUrl = new URL('/app/connect/callback', pending.hubOrigin);
		callbackUrl.searchParams.set('code', pairing.code);
		callbackUrl.searchParams.set('state', pending.state);
		callbackUrl.searchParams.set('site', url.origin);

		throw redirect(303, callbackUrl.toString(), { external: [pending.hubOrigin] });
	},

	cancel: async ({ cookies }) => {
		const pending = readPendingFromCookie(cookies);
		clearPendingCookie(cookies);
		if (!pending) throw redirect(303, isSiteInstance() ? '/admin' : '/app');

		const callbackUrl = new URL('/app/connect/callback', pending.hubOrigin);
		callbackUrl.searchParams.set('cancelled', '1');
		callbackUrl.searchParams.set('state', pending.state);
		throw redirect(303, callbackUrl.toString(), { external: [pending.hubOrigin] });
	}
};
