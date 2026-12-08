/**
 * LIGHTFRAME - Lien public vers une comparaison de vitesse partagée.
 * GET /lf-speed/:jeton → la copie figée au moment du partage, sans connexion. Un lien inconnu,
 * expiré ou coupé répond la même erreur 404, sans rien dire de plus.
 */
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { speedReports } from '#lib/server/pagespeed.js';
import { readSpeedShare } from '#lib/server/speed-share.js';
import { m } from '#lib/paraglide/messages.js';

export const load: PageServerLoad = async ({ params, setHeaders }) => {
	setHeaders({ 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow' });
	const d1 = getServerD1();
	const store = speedReports();
	const share = d1 && store ? await readSpeedShare(d1, store, params.token, new Date()) : null;
	if (!share) throw error(404, m.speed_share_not_found());
	return { share };
};
