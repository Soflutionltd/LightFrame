/**
 * Création de site — bloquée en instance mono-site.
 */
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { isSiteInstance, resolveAdminPrimarySite } from '#lib/server/site-loader.js';

export const load: PageServerLoad = async () => {
	if (!isSiteInstance()) return {};
	const primary = await resolveAdminPrimarySite();
	if (primary) throw redirect(307, `/app/sites/${primary.id}`);
	throw redirect(307, '/setup');
};
