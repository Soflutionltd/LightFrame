import type { Actions, PageServerLoad } from './$types';
import { saveAccountLocale } from '#lib/server/account-locale.js';

export const load: PageServerLoad = async ({ locals, parent }) => {
	const { siteRole } = await parent();
	const user = locals.user as { name?: string | null; email?: string } | undefined;
	return { name: user?.name?.trim() ?? '', email: user?.email ?? '', siteRole };
};

export const actions: Actions = { locale: saveAccountLocale };
