import { env } from 'cloudflare:workers';
import type { Actions, PageServerLoad } from './$types';
import { saveAccountLocale } from '#lib/server/account-locale.js';
import { changeAccountPassword } from '#lib/server/account-password.js';
import { isEmailConfigured } from '#lib/server/email.js';
import { listTotpAuthenticators } from '#lib/server/totp-authenticators.js';

export const load: PageServerLoad = async ({ locals, parent }) => {
	const { siteRole } = await parent();
	const user = locals.user as { id?: string; name?: string | null; email?: string } | undefined;
	const authenticators =
		user?.id && env.AUTH_DB ? await listTotpAuthenticators(env.AUTH_DB, user.id) : [];
	return {
		name: user?.name?.trim() ?? '',
		email: user?.email ?? '',
		siteRole,
		emailConfigured: await isEmailConfigured(env as unknown as Record<string, unknown>),
		authenticators
	};
};

export const actions: Actions = { locale: saveAccountLocale, password: changeAccountPassword };
