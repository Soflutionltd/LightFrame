/**
 * LIGHTFRAME — Gallery extension (widgets + server hooks).
 */
export { galleryWidgetDefinitions } from './widget-definitions.js';
export {
	galleryComponents,
	GALLERY_WIDGET_NAMES,
	galleryWidgetNeedsArtworks,
	GALLERY_STATIC_SAFE_COMPONENTS
} from './widgets.js';
export {
	galleryServerModule,
	gallerySitemapEntries,
	isPublicArtwork
} from './server.js';