/**
 * LIGHTFRAME — GET /download/latest → archive de la dernière version publique.
 * Redirection vers le fichier publié sur GitHub : le site ne sert aucune copie, le fichier est
 * donc le même des deux côtés.
 */
import { error, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { latestManifest } from '#lib/server/updates.js';

export const GET: RequestHandler = async () => {
	let url: string;
	try {
		url = (await latestManifest()).archive.url;
	} catch (cause) {
		error(503, `Release unavailable: ${cause instanceof Error ? cause.message : String(cause)}`);
	}
	// SvelteKit refuse une redirection hors du site sans liste d'origines autorisées.
	redirect(302, url, { external: ['https://github.com'] });
};
