/**
 * LIGHTFRAME — Traduction dans le navigateur (Lingojet) : traductions d'un lot.
 * POST /api/sites/:siteId/translations/browser-result  { type, id, lang, items } → { stored, rejected, skipped }
 *
 * Mêmes droits que la page Traductions. Ce qui arrive est traité comme la réponse d'un moteur :
 * vérifié contre l'original en ligne, rangé avec l'origine machine, jamais par-dessus un texte
 * saisi à la main.
 */
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { parseBrowserResult, readJsonBody, saveBrowserResult } from '#lib/server/content-i18n/browser.js';
import { translatesInBrowser } from '#lib/server/content-i18n/context.js';
import { requireSiteAccess } from '#lib/server/site-access.js';

export const POST: RequestHandler = async ({ params, locals, request }) => {
	const { site } = await requireSiteAccess({ locals }, params.siteId, 'editor');
	const db = getServerD1();
	if (!db) error(503, 'Base de données indisponible');
	const result = parseBrowserResult(await readJsonBody(request, 2_000_000));
	if (!result) error(400, 'Résultat invalide');
	if (!(await translatesInBrowser(site.id))) error(409, 'Le moteur de ce site ne tourne pas dans le navigateur');
	return Response.json(await saveBrowserResult({ db, now: () => new Date() }, site.id, result));
};
