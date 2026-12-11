/**
 * LIGHTFRAME - Statistiques : rapports (D1).
 *
 * Toute requête part du même périmètre : site, jours, filtres. Les attributs de la visite
 * étant recopiés sur chaque événement, un filtre est une simple condition ; le filtre de
 * page garde les visites qui ont vu cette page.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import {
	EVENT_DIMENSIONS,
	SESSION_DIMENSIONS,
	VITAL_THRESHOLDS,
	type AnalyticsDimension,
	type AnalyticsFilterDimension,
	type AnalyticsFilters,
	type AnalyticsGranularity,
	type AnalyticsMetrics,
	type AnalyticsPeriod,
	type AnalyticsPoint,
	type AnalyticsRange,
	type AnalyticsReport,
	type DimensionRows,
	type EventDimension,
	type EventRow,
	type HeatCell,
	type PageRow,
	type RealtimeReport,
	type SessionDimension,
	type SessionRow,
	type SiteVitals,
	type VitalName,
	type VitalPage,
	type VitalSummary
} from '#lib/types/analytics.js';
import type { SpeedVitalsCoverage } from '#lib/types/speed.js';
import { CONTACT_LINK_KINDS, daysBetween, shiftDay, utcDay } from './classify';
import { BOUNCE_SQL, compactAnalytics, DAILY_RETENTION_DAYS, RAW_RETENTION_DAYS, SESSION_AGGREGATES } from './store';

const CONTACT_SQL = CONTACT_LINK_KINDS.map((kind) => `'${kind}'`).join(', ');

/** Clé SQL de chaque dimension de visite (et de la page, qui sert aussi de filtre). */
const DIMENSION_SQL: Record<SessionDimension | 'page', string> = {
	channel: 'channel',
	source: 'source',
	referrer: 'referrer',
	campaign: 'utm_campaign',
	medium: 'utm_medium',
	term: 'utm_term',
	content: 'utm_content',
	network: 'click_network',
	landing: 'landing_path',
	country: 'country',
	region: "country || '|' || region",
	city: "country || '|' || city",
	device: 'device',
	brand: 'brand',
	model: "COALESCE(brand, '') || '|' || model",
	browser: 'browser',
	browser_version: "browser || ' ' || browser_version",
	os: 'os',
	os_version: "os || ' ' || os_version",
	screen: 'screen',
	language: 'language',
	page: 'path'
};

/** Clé et condition de chaque dimension d'événement. Clés composées séparées par « | ». */
const EVENT_SQL: Record<EventDimension, { key: string; where: string }> = {
	click: {
		key: "COALESCE(target_label, '') || '|' || COALESCE(target_href, '') || '|' || COALESCE(link_kind, '')",
		where: "type = 'click'"
	},
	outbound: { key: 'target_href', where: "type = 'click' AND link_kind = 'outbound'" },
	download: { key: 'target_href', where: "type = 'click' AND link_kind = 'download'" },
	contact: {
		key: "link_kind || '|' || COALESCE(target_label, '')",
		where: `type = 'click' AND link_kind IN (${CONTACT_SQL})`
	},
	form: {
		key: "COALESCE(target_label, '') || '|' || COALESCE(block_component, '') || '|' || path",
		where: "type = 'form'"
	},
	block: {
		key: "path || '|' || COALESCE(block_component, '') || '|' || block_id",
		where: "type = 'click' AND block_id IS NOT NULL"
	},
	goal: { key: "goal || '|' || COALESCE(target_label, '')", where: "type = 'conversion'" }
};

const VITAL_NAMES = Object.keys(VITAL_THRESHOLDS) as VitalName[];

const PERIOD_DAYS: Record<Exclude<AnalyticsPeriod, 'custom' | 'today' | 'yesterday'>, number> = {
	'7d': 7,
	'30d': 30,
	'90d': 90,
	'12m': 365
};

export const DEFAULT_LISTS: readonly AnalyticsDimension[] = ['page', 'channel', 'country', 'device', 'click', 'goal'];
export const LIST_LIMIT = 50;

export function isAnalyticsPeriod(value: string | null): value is AnalyticsPeriod {
	return value === 'today' || value === 'yesterday' || value === 'custom' || (value !== null && Object.hasOwn(PERIOD_DAYS, value));
}

export function isAnalyticsDimension(value: string | null): value is AnalyticsDimension {
	return (
		value === 'page' ||
		(SESSION_DIMENSIONS as readonly string[]).includes(value ?? '') ||
		(EVENT_DIMENSIONS as readonly string[]).includes(value ?? '')
	);
}

function isDay(value: string | null): value is string {
	return value !== null && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

export type ResolvedPeriod = {
	period: AnalyticsPeriod;
	range: AnalyticsRange;
	previousRange: AnalyticsRange;
	granularity: AnalyticsGranularity;
};

/** Jours couverts par une période, et période précédente de même longueur. */
export function resolvePeriod(
	period: AnalyticsPeriod,
	today: string,
	custom: { from: string | null; to: string | null } = { from: null, to: null }
): ResolvedPeriod {
	let range: AnalyticsRange;
	if (period === 'today') range = { from: today, to: today };
	else if (period === 'yesterday') range = { from: shiftDay(today, -1), to: shiftDay(today, -1) };
	else if (period === 'custom') {
		const earliest = shiftDay(today, -(DAILY_RETENTION_DAYS - 1));
		if (!isDay(custom.from) || !isDay(custom.to)) return resolvePeriod('30d', today);
		const from = custom.from < earliest ? earliest : custom.from > today ? today : custom.from;
		const to = custom.to > today ? today : custom.to < from ? from : custom.to;
		range = { from, to };
	} else range = { from: shiftDay(today, -(PERIOD_DAYS[period] - 1)), to: today };

	const length = daysBetween(range.from, range.to);
	const granularity: AnalyticsGranularity = length === 1 ? 'hour' : length <= 92 ? 'day' : 'month';
	return {
		period,
		range,
		previousRange: { from: shiftDay(range.from, -length), to: shiftDay(range.from, -1) },
		granularity
	};
}

const FILTER_DIMENSIONS: readonly AnalyticsFilterDimension[] = [
	...(Object.keys(DIMENSION_SQL) as Array<SessionDimension | 'page'>),
	'click',
	'block'
];

/** Filtres lus dans l'adresse (`f_country=FR`, `f_click=...`, `f_block=...`) ; les dimensions inconnues sont ignorées. */
export function parseFilters(params: URLSearchParams): AnalyticsFilters {
	const filters: AnalyticsFilters = {};
	for (const dimension of FILTER_DIMENSIONS) {
		const value = params.get(`f_${dimension}`);
		if (value && value.length <= 300) filters[dimension] = value;
	}
	return filters;
}

/** Période (`period`, `from`, `to`) et filtres lus dans l'adresse du rapport. */
export function readReportQuery(params: URLSearchParams, today: string): { resolved: ResolvedPeriod; filters: AnalyticsFilters } {
	const requested = params.get('period');
	const period: AnalyticsPeriod = isAnalyticsPeriod(requested) ? requested : '30d';
	return {
		resolved: resolvePeriod(period, today, { from: params.get('from'), to: params.get('to') }),
		filters: parseFilters(params)
	};
}

type Scope = { where: string; params: unknown[] };

/** Navigateurs listés dans la couverture des mesures réelles. */
const COVERAGE_BROWSERS = 6;

function scopeOf(siteId: string, range: AnalyticsRange, filters: AnalyticsFilters): Scope {
	let where = 'site_id = ? AND day >= ? AND day <= ?';
	const params: unknown[] = [siteId, range.from, range.to];
	for (const [dimension, value] of Object.entries(filters) as Array<[AnalyticsFilterDimension, string]>) {
		if (dimension === 'page') {
			where += ' AND session IN (SELECT session FROM analytics_events WHERE site_id = ? AND day >= ? AND day <= ? AND path = ?)';
			params.push(siteId, range.from, range.to, value);
		} else if (dimension === 'click' || dimension === 'block') {
			const spec = EVENT_SQL[dimension];
			where += ` AND session IN (SELECT session FROM analytics_events WHERE site_id = ? AND day >= ? AND day <= ? AND ${spec.where} AND (${spec.key}) = ?)`;
			params.push(siteId, range.from, range.to, value);
		} else {
			where += ` AND (${DIMENSION_SQL[dimension]}) = ?`;
			params.push(value);
		}
	}
	return { where, params };
}

const num = (value: unknown): number => Number(value) || 0;
const numOrNull = (value: unknown): number | null =>
	value === null || value === undefined || Number.isNaN(Number(value)) ? null : Number(value);

function emptyMetrics(): AnalyticsMetrics {
	return { visitors: 0, sessions: 0, pageviews: 0, clicks: 0, conversions: 0, contacts: 0, bounces: 0, converting: 0, engagedMs: 0 };
}

function addMetrics(target: AnalyticsMetrics, source: AnalyticsMetrics): AnalyticsMetrics {
	for (const key of Object.keys(target) as Array<keyof AnalyticsMetrics>) target[key] += source[key];
	return target;
}

type MetricsRow = {
	label: string;
	visitors: number;
	sessions: number;
	pageviews: number;
	clicks: number;
	conversions: number;
	contacts: number;
	bounces: number;
	converting: number;
	engaged_ms: number;
};

function toMetrics(row: MetricsRow): AnalyticsMetrics {
	return {
		visitors: num(row.visitors),
		sessions: num(row.sessions),
		pageviews: num(row.pageviews),
		clicks: num(row.clicks),
		conversions: num(row.conversions),
		contacts: num(row.contacts),
		bounces: num(row.bounces),
		converting: num(row.converting),
		engagedMs: num(row.engaged_ms)
	};
}

/** Courbe complète de la période : points vides compris, par heure, jour ou mois. */
async function seriesOf(
	db: D1Like,
	siteId: string,
	range: AnalyticsRange,
	granularity: AnalyticsGranularity,
	filters: AnalyticsFilters,
	rawCutoff: string
): Promise<{ series: AnalyticsPoint[]; partial: boolean; dayVisitors: number | null }> {
	const hasFilters = Object.keys(filters).length > 0;
	const rawRange = { from: range.from < rawCutoff ? rawCutoff : range.from, to: range.to };
	const { where, params } = scopeOf(siteId, rawRange, filters);
	// Une visite compte dans l'heure (ou le jour) où elle commence, comme dans GA4.
	const bucket = granularity === 'hour' ? "strftime('%Y-%m-%dT%H', MIN(created_at) / 1000, 'unixepoch')" : 'MIN(day)';

	const [raw, daily, dayVisitors] = await Promise.all([
		rawRange.from <= rawRange.to
			? db
					.prepare(
						`SELECT bucket AS label, COUNT(DISTINCT visitor) AS visitors, COUNT(*) AS sessions,
						        SUM(pv) AS pageviews, SUM(clk) AS clicks, SUM(conv) AS conversions, SUM(ct) AS contacts,
						        SUM(${BOUNCE_SQL}) AS bounces, SUM(conv > 0 OR ct > 0) AS converting, SUM(eng) AS engaged_ms
						 FROM (
							SELECT ${bucket} AS bucket, session, MAX(visitor) AS visitor, ${SESSION_AGGREGATES}
							FROM analytics_events WHERE ${where}
							GROUP BY session
						 )
						 GROUP BY bucket`
					)
					.bind(...params)
					.all<MetricsRow>()
			: null,
		range.from < rawCutoff && !hasFilters
			? db
					.prepare(
						`SELECT day AS label, visitors, sessions, pageviews, clicks, conversions, contacts, bounces, converting, engaged_ms
						 FROM analytics_daily WHERE site_id = ? AND day >= ? AND day < ?`
					)
					.bind(siteId, range.from, rawCutoff)
					.all<MetricsRow>()
			: null,
		// Par heure, additionner les visiteurs de chaque heure compterait deux fois qui revient.
		granularity === 'hour' && rawRange.from <= rawRange.to
			? db
					.prepare(`SELECT COUNT(DISTINCT visitor) AS visitors FROM analytics_events WHERE ${where}`)
					.bind(...params)
					.first<{ visitors: number }>()
			: null
	]);

	const byLabel = new Map<string, AnalyticsMetrics>();
	for (const row of [...(raw?.results ?? []), ...(daily?.results ?? [])]) {
		const label = granularity === 'month' ? String(row.label).slice(0, 7) : String(row.label);
		byLabel.set(label, addMetrics(byLabel.get(label) ?? emptyMetrics(), toMetrics(row)));
	}

	const labels: string[] = [];
	if (granularity === 'hour') {
		for (let hour = 0; hour < 24; hour++) labels.push(`${range.from}T${String(hour).padStart(2, '0')}`);
	} else {
		for (let day = range.from; day <= range.to; day = shiftDay(day, 1)) {
			const label = granularity === 'month' ? day.slice(0, 7) : day;
			if (labels[labels.length - 1] !== label) labels.push(label);
		}
	}
	return {
		series: labels.map((label) => ({ label, ...(byLabel.get(label) ?? emptyMetrics()) })),
		partial: range.from < rawCutoff && hasFilters,
		dayVisitors: dayVisitors ? num(dayVisitors.visitors) : null
	};
}

async function sessionRows(db: D1Like, scope: Scope, dimension: SessionDimension, limit: number): Promise<SessionRow[]> {
	type Row = { key: string; visitors: number; sessions: number; pageviews: number; bounces: number; engaged_ms: number; converting: number; conversions: number };
	const result = await db
		.prepare(
			`SELECT key, COUNT(DISTINCT visitor) AS visitors, COUNT(*) AS sessions, SUM(pv) AS pageviews,
			        SUM(${BOUNCE_SQL}) AS bounces, SUM(eng) AS engaged_ms, SUM(conv > 0 OR ct > 0) AS converting,
			        SUM(conv) AS conversions
			 FROM (
				SELECT session, MAX(visitor) AS visitor, MAX(${DIMENSION_SQL[dimension]}) AS key, ${SESSION_AGGREGATES}
				FROM analytics_events WHERE ${scope.where}
				GROUP BY session
			 )
			 WHERE key IS NOT NULL AND key <> ''
			 GROUP BY key
			 ORDER BY sessions DESC, pageviews DESC, key
			 LIMIT ?`
		)
		.bind(...scope.params, limit)
		.all<Row>();
	return (result.results ?? []).map((row) => ({
		key: String(row.key),
		visitors: num(row.visitors),
		sessions: num(row.sessions),
		pageviews: num(row.pageviews),
		bounces: num(row.bounces),
		engagedMs: num(row.engaged_ms),
		converting: num(row.converting),
		conversions: num(row.conversions)
	}));
}

async function pageRows(db: D1Like, scope: Scope, limit: number): Promise<PageRow[]> {
	type Row = { key: string; visitors: number; pageviews: number; entries: number; exits: number; avg_engaged: number | null; avg_scroll: number | null };
	const result = await db
		.prepare(
			`SELECT path AS key, COUNT(DISTINCT visitor) AS visitors, COUNT(*) AS pageviews,
			        SUM(entry) AS entries, SUM(rn = 1) AS exits,
			        AVG(engaged_ms) AS avg_engaged, AVG(scroll_pct) AS avg_scroll
			 FROM (
				SELECT path, visitor, entry, engaged_ms, scroll_pct,
				       ROW_NUMBER() OVER (PARTITION BY session ORDER BY created_at DESC, id DESC) AS rn
				FROM analytics_events WHERE ${scope.where} AND type = 'pageview'
			 )
			 GROUP BY path
			 ORDER BY pageviews DESC, key
			 LIMIT ?`
		)
		.bind(...scope.params, limit)
		.all<Row>();
	return (result.results ?? []).map((row) => ({
		key: String(row.key),
		visitors: num(row.visitors),
		pageviews: num(row.pageviews),
		entries: num(row.entries),
		exits: num(row.exits),
		avgEngagedMs: numOrNull(row.avg_engaged),
		avgScroll: numOrNull(row.avg_scroll)
	}));
}

async function eventRows(db: D1Like, scope: Scope, dimension: EventDimension, limit: number): Promise<EventRow[]> {
	const { key, where } = EVENT_SQL[dimension];
	const result = await db
		.prepare(
			`SELECT ${key} AS key, COUNT(*) AS events, COUNT(DISTINCT visitor) AS visitors, COUNT(DISTINCT session) AS sessions
			 FROM analytics_events WHERE ${scope.where} AND ${where}
			 GROUP BY 1
			 HAVING key IS NOT NULL
			 ORDER BY events DESC, key
			 LIMIT ?`
		)
		.bind(...scope.params, limit)
		.all<EventRow>();
	return (result.results ?? []).map((row) => ({
		key: String(row.key),
		events: num(row.events),
		visitors: num(row.visitors),
		sessions: num(row.sessions)
	}));
}

export async function dimensionRows(
	db: D1Like,
	siteId: string,
	range: AnalyticsRange,
	filters: AnalyticsFilters,
	dimension: AnalyticsDimension,
	limit = LIST_LIMIT
): Promise<DimensionRows> {
	const scope = scopeOf(siteId, range, filters);
	if (dimension === 'page') return { kind: 'page', dimension, rows: await pageRows(db, scope, limit) };
	if ((EVENT_DIMENSIONS as readonly string[]).includes(dimension)) {
		const eventDimension = dimension as EventDimension;
		return { kind: 'event', dimension: eventDimension, rows: await eventRows(db, scope, eventDimension, limit) };
	}
	const sessionDimension = dimension as SessionDimension;
	return { kind: 'session', dimension: sessionDimension, rows: await sessionRows(db, scope, sessionDimension, limit) };
}

async function heatmapOf(db: D1Like, scope: Scope): Promise<HeatCell[]> {
	const result = await db
		.prepare(
			`SELECT weekday, hour, COUNT(*) AS sessions
			 FROM (
				SELECT weekday, local_hour AS hour,
				       ROW_NUMBER() OVER (PARTITION BY session ORDER BY created_at, id) AS rn
				FROM analytics_events
				WHERE ${scope.where} AND type = 'pageview' AND weekday IS NOT NULL AND local_hour IS NOT NULL
			 )
			 WHERE rn = 1
			 GROUP BY weekday, hour`
		)
		.bind(...scope.params)
		.all<HeatCell>();
	return (result.results ?? []).map((row) => ({ weekday: num(row.weekday), hour: num(row.hour), sessions: num(row.sessions) }));
}

/** Core Web Vitals des vrais visiteurs sur la période (onglet Vitesse). */
export function siteVitals(db: D1Like, siteId: string, range: AnalyticsRange): Promise<SiteVitals> {
	return vitalsOf(db, scopeOf(siteId, range, {}));
}

/**
 * Couverture des mesures réelles par navigateur : visites, et celles qui ont fourni chaque mesure.
 * Le saut de mise en page (CLS) ne remonte que des navigateurs Chromium : sans ce décompte, un site
 * à forte audience Safari afficherait un CLS mesuré sur une petite part de ses visiteurs.
 */
export async function vitalsCoverage(db: D1Like, siteId: string, range: AnalyticsRange): Promise<SpeedVitalsCoverage[]> {
	const scope = scopeOf(siteId, range, {});
	const { results } = await db
		.prepare(
			`SELECT COALESCE(NULLIF(browser, ''), '') AS browser, COUNT(*) AS pageviews,
			        COUNT(lcp) AS lcp, COUNT(inp) AS inp, COUNT(cls) AS cls
			 FROM analytics_events WHERE ${scope.where} AND type = 'pageview'
			 GROUP BY 1 ORDER BY pageviews DESC LIMIT ${COVERAGE_BROWSERS}`
		)
		.bind(...scope.params)
		.all<SpeedVitalsCoverage>();
	return (results ?? []).map((row) => ({ browser: row.browser, pageviews: num(row.pageviews), lcp: num(row.lcp), inp: num(row.inp), cls: num(row.cls) }));
}

async function vitalsOf(db: D1Like, scope: Scope): Promise<SiteVitals> {
	const columns = VITAL_NAMES.map((name) => {
		const [good, poor] = VITAL_THRESHOLDS[name];
		return `COUNT(${name}) AS ${name}_n,
			SUM(${name} <= ${good}) AS ${name}_good,
			SUM(${name} > ${good} AND ${name} <= ${poor}) AS ${name}_ni,
			SUM(${name} > ${poor}) AS ${name}_poor,
			(SELECT ${name} FROM v WHERE ${name} IS NOT NULL ORDER BY ${name}
			 LIMIT 1 OFFSET (SELECT MAX(0, (COUNT(${name}) * 3 + 3) / 4 - 1) FROM v)) AS ${name}_p75`;
	}).join(',\n');

	const [summaryRow, pages] = await Promise.all([
		db
			.prepare(
				`WITH v AS (SELECT ${VITAL_NAMES.join(', ')} FROM analytics_events WHERE ${scope.where} AND type = 'pageview')
				 SELECT ${columns} FROM v`
			)
			.bind(...scope.params)
			.first<Record<string, unknown>>(),
		db
			.prepare(
				`SELECT path, COUNT(lcp) AS samples, AVG(lcp) AS lcp, AVG(inp) AS inp, AVG(cls) AS cls
				 FROM analytics_events WHERE ${scope.where} AND type = 'pageview' AND lcp IS NOT NULL
				 GROUP BY path HAVING COUNT(lcp) >= 3
				 ORDER BY AVG(lcp) DESC
				 LIMIT 10`
			)
			.bind(...scope.params)
			.all<VitalPage>()
	]);

	const summary: VitalSummary[] = VITAL_NAMES.map((name) => ({
		name,
		p75: numOrNull(summaryRow?.[`${name}_p75`]),
		samples: num(summaryRow?.[`${name}_n`]),
		good: num(summaryRow?.[`${name}_good`]),
		needsImprovement: num(summaryRow?.[`${name}_ni`]),
		poor: num(summaryRow?.[`${name}_poor`])
	}));
	return {
		summary,
		pages: (pages.results ?? []).map((row) => ({
			path: String(row.path),
			samples: num(row.samples),
			lcp: numOrNull(row.lcp),
			inp: numOrNull(row.inp),
			cls: numOrNull(row.cls)
		}))
	};
}

function totalsOf({ series, dayVisitors }: { series: AnalyticsPoint[]; dayVisitors: number | null }): AnalyticsMetrics {
	const totals = series.reduce((total, point) => {
		const { label: _label, ...metrics } = point;
		return addMetrics(total, metrics);
	}, emptyMetrics());
	return dayVisitors === null ? totals : { ...totals, visitors: dayVisitors };
}

export async function analyticsReport(
	db: D1Like,
	siteId: string,
	resolved: ResolvedPeriod,
	filters: AnalyticsFilters,
	now: Date
): Promise<AnalyticsReport> {
	const today = utcDay(now);
	await compactAnalytics(db, today);
	const rawCutoff = shiftDay(today, -(RAW_RETENTION_DAYS - 1));
	const { range, previousRange, granularity } = resolved;
	const scope = scopeOf(siteId, range, filters);

	const [current, previous, heatmap, ...lists] = await Promise.all([
		seriesOf(db, siteId, range, granularity, filters, rawCutoff),
		seriesOf(db, siteId, previousRange, granularity, filters, rawCutoff),
		heatmapOf(db, scope),
		...DEFAULT_LISTS.map((dimension) => dimensionRows(db, siteId, range, filters, dimension))
	]);

	return {
		range,
		previousRange,
		granularity,
		filters,
		totals: totalsOf(current),
		previousTotals: totalsOf(previous),
		series: current.series,
		previousSeries: previous.series,
		partial: current.partial,
		lists: Object.fromEntries(DEFAULT_LISTS.map((dimension, index) => [dimension, lists[index]])),
		heatmap
	};
}

export type VisitsOverview = {
	series: Array<{ day: string; visitors: number }>;
	visitors: number;
	pageviews: number;
	previousVisitors: number;
	topPages: PageRow[];
};

/** Résumé du tableau de bord : 7 derniers jours, semaine d'avant, 3 pages les plus vues. */
export async function visitsOverview(db: D1Like, siteId: string, now: Date): Promise<VisitsOverview> {
	const today = utcDay(now);
	await compactAnalytics(db, today);
	const rawCutoff = shiftDay(today, -(RAW_RETENTION_DAYS - 1));
	const { range, previousRange } = resolvePeriod('7d', today);
	const [current, previous, topPages] = await Promise.all([
		seriesOf(db, siteId, range, 'day', {}, rawCutoff),
		seriesOf(db, siteId, previousRange, 'day', {}, rawCutoff),
		pageRows(db, scopeOf(siteId, range, {}), 3)
	]);
	const totals = totalsOf(current);
	return {
		series: current.series.map((point) => ({ day: point.label, visitors: point.visitors })),
		visitors: totals.visitors,
		pageviews: totals.pageviews,
		previousVisitors: totalsOf(previous).visitors,
		topPages
	};
}

/** Activité des 30 dernières minutes, visiteurs actifs sur les 5 dernières. */
export async function realtimeReport(db: D1Like, siteId: string, now: Date): Promise<RealtimeReport> {
	const nowMs = now.getTime();
	const since = nowMs - 30 * 60 * 1000;
	const activeSince = nowMs - 5 * 60 * 1000;
	type CountRow = { key: string; events: number; visitors: number; sessions: number };
	const grouped = (key: string) =>
		db
			.prepare(
				`SELECT ${key} AS key, COUNT(*) AS events, COUNT(DISTINCT visitor) AS visitors, COUNT(DISTINCT session) AS sessions
				 FROM analytics_events
				 WHERE site_id = ? AND created_at >= ? AND type = 'pageview'
				 GROUP BY 1 HAVING key IS NOT NULL
				 ORDER BY visitors DESC, events DESC
				 LIMIT 8`
			)
			.bind(siteId, since)
			.all<CountRow>();

	const [active, minutes, pages, sources, countries] = await Promise.all([
		db
			.prepare('SELECT COUNT(DISTINCT visitor) AS visitors FROM analytics_events WHERE site_id = ? AND created_at >= ?')
			.bind(siteId, activeSince)
			.first<{ visitors: number }>(),
		db
			.prepare(
				`SELECT CAST((created_at - ?) / 60000 AS INTEGER) AS minute, COUNT(*) AS pageviews
				 FROM analytics_events WHERE site_id = ? AND created_at >= ? AND type = 'pageview'
				 GROUP BY minute`
			)
			.bind(since, siteId, since)
			.all<{ minute: number; pageviews: number }>(),
		grouped('path'),
		grouped('source'),
		grouped('country')
	]);

	const perMinute = Array.from({ length: 30 }, () => 0);
	for (const row of minutes.results ?? []) {
		const index = num(row.minute);
		if (index >= 0 && index < 30) perMinute[index] = num(row.pageviews);
	}
	const rows = (result: { results?: CountRow[] }): EventRow[] =>
		(result.results ?? []).map((row) => ({
			key: String(row.key),
			events: num(row.events),
			visitors: num(row.visitors),
			sessions: num(row.sessions)
		}));
	return {
		visitors: num(active?.visitors),
		perMinute,
		pages: rows(pages),
		sources: rows(sources),
		countries: rows(countries)
	};
}
