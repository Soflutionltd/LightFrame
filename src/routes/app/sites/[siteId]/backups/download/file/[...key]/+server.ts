/**
 * Un fichier du site, pour l'archive assemblée par le navigateur. Limité aux fichiers du site
 * demandé : la clé doit commencer par son identifiant.
 */
import { env } from 'cloudflare:workers';
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { m } from '#lib/paraglide/messages.js';

export const GET: RequestHandler = async (event) => {
	const { site } = await requireSiteAccess(event, event.params.siteId, 'owner');
	const key = event.params.key;
	if (!env.MEDIA_BUCKET) error(503, m.bk_unavailable());
	if (!key.startsWith(`${site.id}/`)) error(404, m.common_invalid_request());
	const object = await env.MEDIA_BUCKET.get(key);
	if (!object) error(404, m.bk_err_file_gone());
	return new Response(object.body, {
		headers: {
			'content-type': 'application/octet-stream',
			'content-length': String(object.size),
			'cache-control': 'private, no-store'
		}
	});
};
