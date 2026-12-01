/**
 * LIGHTFRAME — Styles globaux (load serveur)
 * Charge le site (global_styles) depuis le store actif.
 */

import type { PageServerLoad } from './$types';
import { getServerDb, hasD1 } from '#lib/db/server.js';

export const load: PageServerLoad = async ({ params }) => {
	const writable = hasD1();
	const db = getServerDb();
	const site = await db.getSite(params.siteId).catch(() => null);
	return { siteId: params.siteId, site, writable };
};
