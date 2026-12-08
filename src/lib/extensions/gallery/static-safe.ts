/**
 * Gallery widget component names safe for static HTML rendering (no Svelte imports).
 */
export const GALLERY_STATIC_SAFE_WIDGET_NAMES = [
	'ArtworkGrid',
	'ArtistIndex',
	'ExhibitionTimeline',
	'CatalogueArtist',
	'CatalogueArtwork'
] as const;

export const GALLERY_STATIC_SAFE_COMPONENTS: ReadonlySet<string> = new Set(GALLERY_STATIC_SAFE_WIDGET_NAMES);