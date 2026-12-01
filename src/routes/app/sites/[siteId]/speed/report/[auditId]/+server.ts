/**
 * LIGHTFRAME - Vitesse : film du chargement et détail des ressources d'une analyse, relus à la
 * demande dans son rapport brut gardé (trop lourd pour être chargé avec la page).
 */
import { error } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages.js';
import type { RequestHandler } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { readSpeedReport, speedMediaIndex, speedReports } from '#lib/server/pagespeed.js';
import { requireSiteAccess } from '#lib/server/site-access.js';

export const GET: RequestHandler = async (event) => {
	const { params } = event;
	await requireSiteAccess(event, params.siteId, 'author');
	const db = getServerD1();
	if (!db) error(503, m.speed_no_db());
	const report = await readSpeedReport(db, speedReports(), params.siteId, params.auditId);
	if (!report) error(404, m.speed_err_report_gone());
	const media = await speedMediaIndex(db, params.siteId, [report.detail]);
	// Le passage médian, donc le rapport gardé, peut changer tant que des passages restent à faire.
	return Response.json({ ...report, media }, { headers: { 'cache-control': 'private, no-store' } });
};
