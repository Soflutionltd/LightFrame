/**
 * Publications programmées, reprises toutes les cinq minutes par le déclencheur `scheduled` du Worker.
 */
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { publishDue } from '#lib/server/cms/schedule.js';
import { sweepStoredPages } from '#lib/server/page-store.js';
import { isCronRequest } from '#lib/server/security/cron.js';

export const POST: RequestHandler = async ({ request }) => {
	if (!(await isCronRequest(request))) error(404, 'Not found');
	const db = getServerD1();
	if (!db) return Response.json({ skipped: 'no_db' });
	const result = await publishDue(db);
	// Ménage des pages rangées : périmées, ou d'une version du contenu dépassée. Son échec (base en
	// retard de migration) est journalisé sans masquer le résultat des publications.
	await sweepStoredPages(db, Date.now()).catch((sweepError: unknown) => console.error('[cache] ménage des pages rangées impossible', sweepError));
	// L'échec d'une page n'arrête pas les autres ; il remonte dans les journaux du déclencheur.
	if (result.failed.length > 0) error(500, `Publication programmée impossible : ${result.failed.map((item) => `${item.id} (${item.reason})`).join(', ')}`);
	return Response.json(result);
};
