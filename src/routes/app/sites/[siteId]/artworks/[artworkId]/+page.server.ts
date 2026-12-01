/**
 * LIGHTFRAME — Éditeur d'œuvre : charge la fiche côté serveur.
 * L'adapter choisit le store (D1 ou Supabase) ; le client n'écrit que via l'API.
 */
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import { isSupabaseConfigured } from '#lib/supabase/client.js';
import type { Artwork } from '#lib/db/types.js';
import { m } from '#lib/paraglide/messages.js';

export const load: PageServerLoad = async ({ params }) => {
	const persisted = hasD1() || isSupabaseConfigured;
	if (!persisted || params.artworkId === 'new') {
		return { artwork: null as Artwork | null, source: persisted ? ('db' as const) : ('none' as const) };
	}

	const found = await getServerDb()
		.getArtwork(params.artworkId)
		.catch(() => null);
	if (!found || found.site_id !== params.siteId) throw error(404, m.art_err_not_found());

	return { artwork: found as Artwork | null, source: 'db' as const };
};
