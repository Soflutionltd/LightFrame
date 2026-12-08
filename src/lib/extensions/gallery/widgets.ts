/**
 * LIGHTFRAME — Gallery extension: public widget components.
 */
import type { Component } from 'svelte';
import ArtworkGrid from '#lib/components/widgets/ArtworkGrid.svelte';
import ArtistIndex from '#lib/components/widgets/ArtistIndex.svelte';
import ExhibitionTimeline from '#lib/components/widgets/ExhibitionTimeline.svelte';
import CatalogueArtist from '#lib/components/widgets/CatalogueArtist.svelte';
import CatalogueArtwork from '#lib/components/widgets/CatalogueArtwork.svelte';

export const GALLERY_WIDGET_NAMES = [
	'ArtworkGrid',
	'ArtistIndex',
	'ExhibitionTimeline',
	'CatalogueArtist',
	'CatalogueArtwork'
] as const;

export type GalleryWidgetName = (typeof GALLERY_WIDGET_NAMES)[number];

export const galleryComponents: Record<GalleryWidgetName, Component<Record<string, unknown>>> = {
	ArtworkGrid,
	ArtistIndex,
	ExhibitionTimeline,
	CatalogueArtist,
	CatalogueArtwork
};

export { galleryWidgetNeedsArtworks, GALLERY_ARTWORK_WIDGETS } from './widget-meta.js';
export { GALLERY_STATIC_SAFE_COMPONENTS } from './static-safe.js';