import { error } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';
import { hasExtension } from '#lib/extensions/index.js';
import { m } from '#lib/paraglide/messages.js';

/** Écrans de l'extension Galerie d'art : introuvables si elle n'est pas active sur le site. */
export const load: LayoutServerLoad = async ({ parent }) => {
	const { extensions } = await parent();
	if (!hasExtension(extensions, 'gallery')) throw error(404, m.common_page_not_found());
	return {};
};
