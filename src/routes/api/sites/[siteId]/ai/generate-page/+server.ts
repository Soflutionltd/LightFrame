/**
 * LIGHTFRAME — API génération de page par IA
 * POST /api/sites/:siteId/ai/generate-page  { prompt }  → { blocks }
 *
 * Ne persiste rien : l'éditeur insère les blocs renvoyés.
 */

import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerAI } from '#lib/ai/server.js';
import { generatePageBlocks } from '#lib/ai/server.js';
import { requireSiteAccess } from '#lib/server/site-access.js';

export const POST: RequestHandler = async ({ params, request, locals }) => {
	const { site } = await requireSiteAccess({ locals }, params.siteId, 'author');

	const provider = getServerAI();
	if (!provider) {
		throw error(503, 'IA non configurée. Activez le binding Workers AI ou définissez OPENAI_API_KEY.');
	}

	const body = (await request.json().catch(() => ({}))) as { prompt?: string };
	const prompt = body.prompt?.trim();
	if (!prompt) throw error(400, 'prompt requis');

	try {
		const blocks = await generatePageBlocks(provider, prompt, site.extensions);
		return Response.json({ provider: provider.name, blocks });
	} catch (e) {
		throw error(502, e instanceof Error ? e.message : 'Échec de la génération');
	}
};
