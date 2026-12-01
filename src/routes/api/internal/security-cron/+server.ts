/**
 * Contrôle de sécurité horaire, appelé uniquement par le déclencheur `scheduled` du Worker.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isCronRequest, scanSites } from '#lib/server/security/cron.js';

export const POST: RequestHandler = async ({ request }) => {
	if (!(await isCronRequest(request))) error(404, 'Not found');
	const results = await scanSites('schedule');
	if (!results) error(503, 'Base D1 absente : contrôle impossible.');
	return json({ sites: results.size, findings: [...results.values()].reduce((sum, list) => sum + list.length, 0) });
};
