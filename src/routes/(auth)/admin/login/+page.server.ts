import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { isSiteInstance } from '#lib/server/site-loader.js';

/** Sur le produit, /admin reste le login canonique. */
export const load: PageServerLoad = async ({ locals }) => {
	const user = (locals as { user?: unknown }).user;
	if (user) {
		throw redirect(303, isSiteInstance() ? '/admin' : '/app');
	}
	if (!isSiteInstance()) {
		throw redirect(303, '/admin');
	}
	return {};
};
