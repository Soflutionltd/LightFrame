/**
 * LIGHTFRAME - Statistiques de fréquentation du site (admin).
 */
import type { PageServerLoad } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { utcDay } from '#lib/server/analytics/classify.js';
import { analyticsReport, readReportQuery } from '#lib/server/analytics/report.js';

export const load: PageServerLoad = async ({ params, url, parent }) => {
	await parent();
	const now = new Date();
	const { resolved, filters } = readReportQuery(url.searchParams, utcDay(now));
	const db = getServerD1();
	if (!db) return { period: resolved.period, report: null };
	return { period: resolved.period, report: await analyticsReport(db, params.siteId, resolved, filters, now) };
};
