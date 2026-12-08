import type { LayoutServerLoad } from './$types';
import { assertGalleryExtension } from '#lib/extensions/gallery/admin/layout-guard.js';

/** Écrans de l'extension Galerie d'art : introuvables si elle n'est pas active sur le site. */
export const load: LayoutServerLoad = async ({ parent }) => {
	const { extensions } = await parent();
	assertGalleryExtension(extensions);
	return {};
};
