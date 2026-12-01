/**
 * LIGHTFRAME — POST /api/sites/:siteId/media/:mediaId/alt-suggestion
 * Propose un texte alternatif lu dans l'image par l'IA. Rien n'est enregistré :
 * la personne relit, corrige, puis valide (PATCH du média).
 */
import { error } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import type { RequestHandler } from './$types';
import { getServerStorage, hasR2 } from '#lib/db/server.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { ALT_SUGGESTION_MAX_BYTES, ALT_SUGGESTION_TYPES, hasAI, suggestAltText } from '#lib/ai/server.js';
import { resolveSiteSettings } from '#lib/utils/site-settings.js';
import { fileSize } from '#lib/i18n.js';
import { m } from '#lib/paraglide/messages.js';

export const POST: RequestHandler = async ({ params, locals }) => {
	const { site } = await requireSiteAccess({ locals }, params.siteId, 'author');
	if (!hasR2()) throw error(503, m.media_err_storage());
	if (!hasAI()) throw error(503, m.media_err_ai_off());

	const media = (await getServerStorage().list(params.siteId)).find((item) => item.id === params.mediaId);
	if (!media) throw error(404, m.media_err_not_found());
	if (!ALT_SUGGESTION_TYPES.includes(media.type)) {
		throw error(400, m.media_err_ai_types());
	}
	if (media.size > ALT_SUGGESTION_MAX_BYTES) {
		throw error(400, m.media_err_ai_too_big({ size: fileSize(ALT_SUGGESTION_MAX_BYTES) }));
	}

	const object = await env.MEDIA_BUCKET?.get(media.filename);
	if (!object) throw error(404, m.media_err_storage_missing());

	const context = media.original_name ? `nom du fichier « ${media.original_name} »` : '';
	try {
		const alt = await suggestAltText(
			{ bytes: await object.arrayBuffer(), type: media.type },
			context,
			resolveSiteSettings(site.settings).language
		);
		return Response.json({ alt });
	} catch (cause) {
		throw error(502, cause instanceof Error ? cause.message : m.media_suggestion_unavailable());
	}
};
