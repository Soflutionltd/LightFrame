/**
 * Prolonge silencieusement une session d'aperçu par lien (cookie), et renouvelle les jetons courts
 * d'assistant avant expiration. Appelé par le cadre d'aperçu en arrière-plan.
 */

import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { resolvePrimarySite } from '#lib/server/site-loader.js';
import { renewPreviewSession } from '#lib/server/preview.js';

export const GET: RequestHandler = async ({ cookies, url, setHeaders }) => {
	setHeaders({ 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow' });

	const site = await resolvePrimarySite();
	if (!site) throw error(404, 'Page introuvable');

	const renewed = await renewPreviewSession(cookies, url, site.id);
	if (!renewed) throw error(401, 'Aucune session d’aperçu active à prolonger.');

	return json({
		expires_at: renewed.expiresAt.toISOString(),
		rotated: renewed.rotated
	});
};