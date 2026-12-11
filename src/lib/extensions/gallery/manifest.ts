/**
 * LIGHTFRAME — Gallery extension metadata manifest (icon-free, SSR/server safe).
 */
import { m } from '#lib/paraglide/messages.js';
import type { ExtensionMeta } from '#lib/extensions/manifest.js';

export const galleryManifest: ExtensionMeta<'gallery'> = {
	id: 'gallery',
	version: '1.2.0',
	updatedAt: '2026-12-10',
	get name() {
		return m.ext_gallery_name();
	},
	get description() {
		return m.ext_gallery_description();
	},
	components: ['ArtworkGrid', 'ArtistIndex', 'ExhibitionTimeline', 'CatalogueArtist', 'CatalogueArtwork'],
	templates: ['gallery'],
	adminPaths: ['/artworks']
};
