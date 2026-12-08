import type { LayoutServerLoad } from './$types';
import { assertAppStatsExtension } from '#lib/extensions/appstats/admin/layout-guard.js';

/** Écrans de l'extension Statistiques d'application : introuvables si elle n'est pas active sur le site. */
export const load: LayoutServerLoad = async ({ parent }) => {
	const { extensions } = await parent();
	assertAppStatsExtension(extensions);
	return {};
};
