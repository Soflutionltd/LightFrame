/**
 * LIGHTFRAME - Statistiques : une liste à la demande (`?dim=browser`), avec la même période
 * et les mêmes filtres que la page.
 */
import { error } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages.js';
import type { RequestHandler } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { utcDay } from '#lib/server/analytics/classify.js';
import { LIST_LIMIT, dimensionRows, isAnalyticsDimension, readReportQuery } from '#lib/server/analytics/report.js';
import { requireSiteAccess } from '#lib/server/site-access.js';

const EXPORT_LIMIT = 1000;

export const GET: RequestHandler = async (event) => {
	const { params, url } = event;
	await requireSiteAccess(event, params.siteId, 'author');
	const dimension = url.searchParams.get('dim');
	if (!isAnalyticsDimension(dimension)) error(400, m.stats_err_dimension());
	const db = getServerD1();
	if (!db) error(503, m.stats_err_unavailable());

	const { resolved, filters } = readReportQuery(url.searchParams, utcDay(new Date()));
	const limit = url.searchParams.get('all') === '1' ? EXPORT_LIMIT : LIST_LIMIT;
	const rows = await dimensionRows(db, params.siteId, resolved.range, filters, dimension, limit);
	return Response.json(rows, { headers: { 'cache-control': 'private, no-store' } });
};
