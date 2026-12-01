/**
 * LIGHTFRAME - Statistiques : visiteurs en ce moment (5 dernières minutes) et pages vues
 * minute par minute sur la dernière demi-heure.
 */
import { error } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages.js';
import type { RequestHandler } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { realtimeReport } from '#lib/server/analytics/report.js';
import { requireSiteAccess } from '#lib/server/site-access.js';

export const GET: RequestHandler = async (event) => {
	await requireSiteAccess(event, event.params.siteId, 'author');
	const db = getServerD1();
	if (!db) error(503, m.stats_err_unavailable());
	const report = await realtimeReport(db, event.params.siteId, new Date());
	return Response.json(report, { headers: { 'cache-control': 'private, no-store' } });
};
