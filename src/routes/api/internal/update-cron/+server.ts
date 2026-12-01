/**
 * Mises à jour d'une instance auto-hébergée, appelées uniquement par le déclencheur `scheduled`
 * du Worker : clôt une mise à jour en attente et, une fois par heure, installe la version
 * disponible si « Mises à jour automatiques » est coché. Sans effet dans la flotte.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isCronRequest } from '#lib/server/security/cron.js';
import { runScheduledSelfUpdate } from '#lib/server/updates.js';

export const POST: RequestHandler = async ({ request }) => {
	if (!(await isCronRequest(request))) error(404, 'Not found');
	return json(await runScheduledSelfUpdate());
};
