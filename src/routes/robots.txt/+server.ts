/**
 * LIGHTFRAME — GET /robots.txt
 * Site servi à la racine : ses réglages SEO (option anti entraînement des IA).
 * Instance produit : tout est ouvert sauf l'admin et l'API.
 */

import type { RequestHandler } from './$types';
import { resolvePrimarySite } from '#lib/server/site-loader.js';
import { buildRobotsTxt } from '#lib/server/seo.js';

export const GET: RequestHandler = async ({ url }) => {
	const site = await resolvePrimarySite();
	return new Response(buildRobotsTxt(site, url.origin), {
		headers: {
			'Content-Type': 'text/plain; charset=utf-8',
			'Cache-Control': 'public, max-age=3600'
		}
	});
};
