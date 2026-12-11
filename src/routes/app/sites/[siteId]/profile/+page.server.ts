import { env } from 'cloudflare:workers';
import type { Actions, PageServerLoad } from './$types';
import { saveAccountLocale } from '#lib/server/account-locale.js';
import { changeAccountPassword } from '#lib/server/account-password.js';
import { isEmailConfigured } from '#lib/server/email.js';
import { listMobileDevices } from '#lib/server/mobile/sessions.js';
import { listTotpAuthenticators } from '#lib/server/totp-authenticators.js';

export const load: PageServerLoad = async ({ locals, parent }) => {
	const { siteRole } = await parent();
	const user = locals.user as
		| { id?: string; name?: string | null; email?: string; username?: string | null; displayUsername?: string | null }
		| undefined;
	const [authenticators, mobileDevices] =
		user?.id && env.AUTH_DB
			? await Promise.all([
					listTotpAuthenticators(env.AUTH_DB, user.id),
					listMobileDevices(env.AUTH_DB, user.id)
				])
			: [[], []];
	return {
		username: user?.displayUsername?.trim() || user?.username?.trim() || '',
		name: user?.name?.trim() ?? '',
		email: user?.email ?? '',
		siteRole,
		emailConfigured: await isEmailConfigured(env as unknown as Record<string, unknown>),
		authenticators,
		mobileDevices
	};
};

export const actions: Actions = { locale: saveAccountLocale, password: changeAccountPassword };
