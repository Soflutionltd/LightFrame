/**
 * LIGHTFRAME - Statistiques d'application : rapport du tableau de bord (D1).
 *
 * L'empreinte d'une personne change chaque jour : compter les empreintes distinctes d'une
 * période revient à additionner les personnes actives de chaque jour, comme les visiteurs du site.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import type { AnalyticsGranularity, AnalyticsRange } from '#lib/types/analytics.js';
import {
	APP_PLATFORMS,
	type AppMetrics,
	type AppNamedEventRow,
	type AppPlatform,
	type AppPoint,
	type AppRow,
	type AppStatsReport,
	type AppVersionRow
} from '#lib/types/appstats.js';
import { shiftDay } from '../analytics/classify';
import type { ResolvedPeriod } from '../analytics/report';

export const APP_LIST_LIMIT = 50;

const METRICS_SQL = `COUNT(DISTINCT visitor) AS people,
	COALESCE(SUM(type = 'open'), 0) AS opens,
	COALESCE(SUM(type = 'screen'), 0) AS screens,
	COALESCE(SUM(type = 'event'), 0) AS events`;

const SCOPE_SQL = 'site_id = ? AND day >= ? AND day <= ?';

type MetricsRow = { people: number; opens: number; screens: number; events: number };

const num = (value: unknown): number => Number(value) || 0;

function emptyMetrics(): AppMetrics {
	return { people: 0, opens: 0, screens: 0, events: 0 };
}

function toMetrics(row: MetricsRow | null): AppMetrics {
	return row ? { people: num(row.people), opens: num(row.opens), screens: num(row.screens), events: num(row.events) } : emptyMetrics();
}

function isPlatform(value: unknown): value is AppPlatform {
	return (APP_PLATFORMS as readonly unknown[]).includes(value);
}

async function totalsOf(db: D1Like, siteId: string, range: AnalyticsRange): Promise<AppMetrics> {
	const row = await db
		.prepare(`SELECT ${METRICS_SQL} FROM app_events WHERE ${SCOPE_SQL}`)
		.bind(siteId, range.from, range.to)
		.first<MetricsRow>();
	return toMetrics(row);
}

/** Courbe complète de la période : points vides compris, par heure, jour ou mois. */
async function seriesOf(db: D1Like, siteId: string, range: AnalyticsRange, granularity: AnalyticsGranularity): Promise<AppPoint[]> {
	const bucket =
		granularity === 'hour'
			? "strftime('%Y-%m-%dT%H', created_at / 1000, 'unixepoch')"
			: granularity === 'month'
				? 'substr(day, 1, 7)'
				: 'day';
	const result = await db
		// `bucket`, pas `label` : la table a une colonne de ce nom, que GROUP BY prendrait à la place de l'alias.
		.prepare(`SELECT ${bucket} AS bucket, ${METRICS_SQL} FROM app_events WHERE ${SCOPE_SQL} GROUP BY bucket`)
		.bind(siteId, range.from, range.to)
		.all<MetricsRow & { bucket: string }>();
	const byLabel = new Map((result.results ?? []).map((row) => [String(row.bucket), toMetrics(row)]));

	const labels: string[] = [];
	if (granularity === 'hour') {
		for (let hour = 0; hour < 24; hour++) labels.push(`${range.from}T${String(hour).padStart(2, '0')}`);
	} else {
		for (let day = range.from; day <= range.to; day = shiftDay(day, 1)) {
			const label = granularity === 'month' ? day.slice(0, 7) : day;
			if (labels[labels.length - 1] !== label) labels.push(label);
		}
	}
	return labels.map((label) => ({ label, ...(byLabel.get(label) ?? emptyMetrics()) }));
}

/** Classement d'une colonne, par nombre d'événements (`count`) ou par personnes actives (`people`). */
async function rowsOf(
	db: D1Like,
	siteId: string,
	range: AnalyticsRange,
	column: 'name' | 'platform' | 'country',
	condition: string,
	order: 'count' | 'people'
): Promise<AppRow[]> {
	const result = await db
		.prepare(
			`SELECT ${column} AS key, COUNT(*) AS count, COUNT(DISTINCT visitor) AS people
			 FROM app_events
			 WHERE ${SCOPE_SQL} AND ${condition} AND ${column} IS NOT NULL AND ${column} <> ''
			 GROUP BY ${column}
			 ORDER BY ${order} DESC, ${order === 'count' ? 'people' : 'count'} DESC, key
			 LIMIT ?`
		)
		.bind(siteId, range.from, range.to, APP_LIST_LIMIT)
		.all<{ key: string; count: number; people: number }>();
	return (result.results ?? []).map((row) => ({ key: String(row.key), count: num(row.count), people: num(row.people) }));
}

async function namedEventsOf(db: D1Like, siteId: string, range: AnalyticsRange): Promise<AppNamedEventRow[]> {
	const result = await db
		.prepare(
			`SELECT name, COALESCE(label, '') AS label, COUNT(*) AS count, COUNT(DISTINCT visitor) AS people
			 FROM app_events
			 WHERE ${SCOPE_SQL} AND type = 'event'
			 GROUP BY name, COALESCE(label, '')
			 ORDER BY count DESC, people DESC, name, label
			 LIMIT ?`
		)
		.bind(siteId, range.from, range.to, APP_LIST_LIMIT)
		.all<{ name: string; label: string; count: number; people: number }>();
	return (result.results ?? []).map((row) => ({
		name: String(row.name),
		label: String(row.label),
		count: num(row.count),
		people: num(row.people)
	}));
}

/** Versions de l'application, par plateforme, classées par personnes actives. */
async function versionsOf(db: D1Like, siteId: string, range: AnalyticsRange): Promise<AppVersionRow[]> {
	const result = await db
		.prepare(
			`SELECT platform, app_version AS version, COUNT(*) AS count, COUNT(DISTINCT visitor) AS people
			 FROM app_events
			 WHERE ${SCOPE_SQL} AND app_version IS NOT NULL
			 GROUP BY platform, app_version
			 ORDER BY people DESC, count DESC, platform, version
			 LIMIT ?`
		)
		.bind(siteId, range.from, range.to, APP_LIST_LIMIT)
		.all<{ platform: string; version: string; count: number; people: number }>();
	return (result.results ?? []).flatMap((row) =>
		isPlatform(row.platform)
			? [{ platform: row.platform, version: String(row.version), count: num(row.count), people: num(row.people) }]
			: []
	);
}

export async function appStatsReport(db: D1Like, siteId: string, resolved: ResolvedPeriod): Promise<AppStatsReport> {
	const { range, previousRange, granularity } = resolved;
	const [any, totals, previousTotals, series, previousSeries, screens, events, platforms, versions, countries] = await Promise.all([
		db.prepare('SELECT 1 AS found FROM app_events WHERE site_id = ? LIMIT 1').bind(siteId).first<{ found: number }>(),
		totalsOf(db, siteId, range),
		totalsOf(db, siteId, previousRange),
		seriesOf(db, siteId, range, granularity),
		seriesOf(db, siteId, previousRange, granularity),
		rowsOf(db, siteId, range, 'name', "type = 'screen'", 'count'),
		namedEventsOf(db, siteId, range),
		rowsOf(db, siteId, range, 'platform', '1 = 1', 'people'),
		versionsOf(db, siteId, range),
		rowsOf(db, siteId, range, 'country', '1 = 1', 'people')
	]);
	return {
		range,
		previousRange,
		granularity,
		connected: any !== null,
		totals,
		previousTotals,
		series,
		previousSeries,
		screens,
		events,
		platforms,
		versions,
		countries
	};
}
