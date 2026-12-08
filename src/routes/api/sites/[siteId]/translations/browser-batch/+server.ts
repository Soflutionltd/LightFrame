/**
 * LIGHTFRAME — Traduction dans le navigateur (Lingojet) : lot suivant de la file.
 * POST /api/sites/:siteId/translations/browser-batch  { prefer?, tried? } → { batch, waiting }
 *
 * Mêmes droits que la page Traductions. La demande change la base (un contenu à jour sort de la
 * file), d'où le POST.
 */
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { nextBrowserBatch, parseBrowserBatchRequest, readJsonBody } from '#lib/server/content-i18n/browser.js';
import { translatesInBrowser } from '#lib/server/content-i18n/context.js';
import { requireSiteAccess } from '#lib/server/site-access.js';

export const POST: RequestHandler = async ({ params, locals, request }) => {
	const { site } = await requireSiteAccess({ locals }, params.siteId, 'editor');
	const db = getServerD1();
	if (!db) error(503, 'Base de données indisponible');
	const input = parseBrowserBatchRequest(await readJsonBody(request, 256_000));
	if (!input) error(400, 'Demande invalide');
	if (!(await translatesInBrowser(site.id))) error(409, 'Le moteur de ce site ne tourne pas dans le navigateur');
	return Response.json(await nextBrowserBatch({ db, now: () => new Date() }, site.id, input.prefer, input.tried));
};
