/**
 * Passages d'analyse de vitesse en attente, repris toutes les cinq minutes par le déclencheur
 * `scheduled` du Worker : analyse après publication, passages suivants d'une analyse à la main.
 */
import { env } from 'cloudflare:workers';
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { pageSpeedKey, processSpeedQueue, speedReports } from '#lib/server/pagespeed.js';
import { isCronRequest } from '#lib/server/security/cron.js';

export const POST: RequestHandler = async ({ request }) => {
	if (!(await isCronRequest(request))) error(404, 'Not found');
	const db = getServerD1();
	const key = pageSpeedKey(env);
	if (!db) return Response.json({ skipped: 'no_db' });
	if (!key) return Response.json({ skipped: 'no_key' });
	return Response.json(await processSpeedQueue({ db, key, reports: speedReports() }));
};
