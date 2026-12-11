/**
 * LIGHTFRAME — Redirection de compatibilité de l'ancien `/screen?path=...`
 * vers la route propre `/extension/<slug>`.
 */
import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { activeLinkedScreens, linkedScreenSlug } from '#lib/extensions/linked-screens.js';
import { m } from '#lib/paraglide/messages.js';

export const load: PageServerLoad = async ({ parent, params, url }) => {
	const { linkedScreens, monoSite } = await parent();
	const requestedPath = url.searchParams.get('path') ?? '';
	const active = activeLinkedScreens(linkedScreens);
	const screen = active.find((entry) => entry.path === requestedPath);
	if (!screen) {
		throw error(404, m.common_invalid_request());
	}
	const slug = linkedScreenSlug(screen, active);
	const base = monoSite ? '/admin' : `/app/sites/${params.siteId}`;
	throw redirect(302, `${base}/extension/${slug}`);
};
