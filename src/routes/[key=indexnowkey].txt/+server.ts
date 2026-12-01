/**
 * LIGHTFRAME — GET /{clé}.txt : preuve de propriété IndexNow du site servi à la racine.
 */
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { indexNowState } from '#lib/server/indexnow.js';
import { resolvePrimarySite } from '#lib/server/site-loader.js';

export const GET: RequestHandler = async ({ params }) => {
	const db = getServerD1();
	const site = db ? await resolvePrimarySite() : null;
	if (!db || !site) throw error(404, 'Page introuvable');

	const { key } = await indexNowState(db, site.id);
	if (key !== params.key) throw error(404, 'Page introuvable');

	return new Response(key, {
		headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' }
	});
};
