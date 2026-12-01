/**
 * Produit : /admin = login.
 * Déjà connecté → /app (en mono-site, /app redirige vers /admin CMS).
 */
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const user = (locals as { user?: unknown }).user;
	if (user) throw redirect(303, '/app');
	return {};
};
