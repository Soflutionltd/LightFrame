/**
 * LIGHTFRAME - Adresse inconnue de l'administration.
 * Sans cette route, SvelteKit rendrait l'erreur hors des layouts de l'administration, donc sans ses styles.
 */
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
	error(404, 'Page introuvable');
};
