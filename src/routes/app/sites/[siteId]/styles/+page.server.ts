/**
 * LIGHTFRAME — Styles globaux (load serveur)
 * Charge le site (global_styles) depuis le store actif.
 */

import type { PageServerLoad } from './$types';
import { getServerDb, hasD1 } from '#lib/db/server.js';

export const load: PageServerLoad = async ({ params }) => {
	// Sans D1 (vite dev seul) : styles par défaut, rien n'est enregistré.
	if (!hasD1()) return { siteId: params.siteId, site: null, writable: false };
	const site = await getServerDb().getSite(params.siteId).catch(() => null);
	return { siteId: params.siteId, site, writable: true };
};
