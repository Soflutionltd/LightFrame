/**
 * Gallery widget metadata without Svelte imports (safe for public bundles).
 */
export const GALLERY_ARTWORK_WIDGETS = new Set<string>(['ArtworkGrid', 'ArtistIndex']);

export function galleryWidgetNeedsArtworks(component: string): boolean {
	return GALLERY_ARTWORK_WIDGETS.has(component);
}