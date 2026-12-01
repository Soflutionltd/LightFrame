/** LIGHTFRAME — GET /api/shop/download/:token : fichier d'un produit numérique payé (lien de l'e-mail). */
import { env } from 'cloudflare:workers';
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { useDownload } from '#lib/server/shop/checkout.js';
import { getProduct } from '#lib/server/shop/store.js';
import { resolvePrimarySite } from '#lib/server/site-loader.js';
import { publicText } from '#lib/content-i18n/public-text.js';

export const GET: RequestHandler = async ({ params }) => {
	const db = getServerD1();
	const bucket = env.MEDIA_BUCKET;
	// Messages dans la langue principale du site : le lien vient d'un e-mail, sans préfixe de langue.
	const lang = (await resolvePrimarySite())?.settings?.language ?? 'fr';
	if (!db || !bucket || params.token.length < 40 || params.token.length > 120) throw error(404, publicText(lang, 'downloadNotFound'));
	const grant = await useDownload(db, params.token);
	if (!grant) throw error(410, publicText(lang, 'downloadExpired'));
	const product = await getProduct(db, grant.siteId, grant.productId);
	if (!product?.file_key) throw error(404, publicText(lang, 'downloadNotFound'));
	const object = await bucket.get(product.file_key);
	if (!object) throw error(404, publicText(lang, 'downloadNotFound'));
	const name = (product.file_name || 'fichier').replace(/["\\\r\n]/g, '_');
	return new Response(object.body as ReadableStream, {
		headers: {
			'content-type': object.httpMetadata?.contentType ?? 'application/octet-stream',
			'content-disposition': `attachment; filename="${name}"; filename*=UTF-8''${encodeURIComponent(product.file_name || 'fichier')}`,
			'cache-control': 'private, no-store',
			'x-content-type-options': 'nosniff'
		}
	});
};
