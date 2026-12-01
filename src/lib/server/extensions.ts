/**
 * LIGHTFRAME — Extensions côté serveur : écrans et données d'une extension inactive n'existent pas.
 */

import { error } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages.js';
import { hasExtension, type ExtensionId } from '#lib/extensions/index.js';
import type { DatabaseAdapter, PublicArtwork } from '#lib/db/types.js';
import type { Site } from '#lib/types/index.js';
import type { Artwork } from '#lib/supabase/artworks.js';

/** 404 si l'extension n'est pas active sur le site (on ne révèle pas l'écran). */
export function requireExtension(site: Pick<Site, 'extensions'>, id: ExtensionId): void {
	if (!hasExtension(site.extensions, id)) throw error(404, m.common_page_not_found());
}

/** Œuvre visible du public : publiée ou vendue (les brouillons restent dans l'admin). */
export function isPublicArtwork(artwork: Pick<Artwork, 'status'>): boolean {
	return artwork.status === 'published' || artwork.status === 'sold';
}

/** Œuvres publiées du site, ou aucune si la galerie n'y est pas active. */
export function sitePublishedArtworks(
	db: DatabaseAdapter,
	site: Pick<Site, 'id' | 'extensions'>
): Promise<PublicArtwork[]> {
	return hasExtension(site.extensions, 'gallery') ? db.getPublishedArtworks(site.id) : Promise.resolve([]);
}
