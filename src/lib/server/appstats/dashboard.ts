/**
 * LIGHTFRAME - Statistiques d'application : données du tableau de bord (page d'accueil de l'extension).
 * Même rôle minimal que les statistiques du site (auteur) ; 404 si l'extension n'est pas active.
 */
import { getServerD1, hasD1 } from '#lib/db/server.js';
import type { AnalyticsPeriod } from '#lib/types/analytics.js';
import type { AppStatsReport } from '#lib/types/appstats.js';
import { utcDay } from '../analytics/classify';
import { readReportQuery } from '../analytics/report';
import { requireExtension } from '../extensions';
import { requireSiteAccess } from '../site-access';
import { appStatsReport } from './report';

export const APP_COLLECT_PATH = '/api/collect/app';

export type AppStatsDashboard = {
	period: AnalyticsPeriod;
	/** null sans base D1 : rien ne peut être collecté ni affiché. */
	report: AppStatsReport | null;
	/** Adresse complète à laquelle l'application envoie ses événements. */
	collectUrl: string;
};

export async function loadAppStatsDashboard(event: {
	params: { siteId: string };
	url: URL;
	locals: { user?: unknown };
}): Promise<AppStatsDashboard> {
	const { params, url } = event;
	// Sans aucune base (mode démo), il n'y a ni compte ni site à contrôler.
	if (hasD1()) {
		const { site } = await requireSiteAccess(event, params.siteId, 'author');
		requireExtension(site, 'appstats');
	}
	const { resolved } = readReportQuery(url.searchParams, utcDay(new Date()));
	const db = getServerD1();
	return {
		period: resolved.period,
		report: db ? await appStatsReport(db, params.siteId, resolved) : null,
		collectUrl: `${url.origin}${APP_COLLECT_PATH}`
	};
}
