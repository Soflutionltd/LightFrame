/**
 * LIGHTFRAME — Ancienne page « Mises à jour » : la version de Lightframe et ses mises à jour
 * vivent désormais en tête de la page Extensions.
 */
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
	redirect(301, url.pathname.replace(/\/updates\/?$/, '/extensions'));
};
