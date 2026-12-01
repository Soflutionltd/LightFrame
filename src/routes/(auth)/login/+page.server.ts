import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { isSiteInstance } from '#lib/server/site-loader.js';

/** Entrée auth : mono-site → /admin/login, produit → /admin. */
export const load: PageServerLoad = () => {
  redirect(301, isSiteInstance() ? '/admin/login' : '/admin');
};
