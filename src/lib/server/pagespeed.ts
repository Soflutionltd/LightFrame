/**
 * LIGHTFRAME - Vitesse : analyse d'une page publiée par l'API PageSpeed Insights de Google
 * (le même moteur Lighthouse et la même note que pagespeed.web.dev).
 *
 * Secret d'instance : `PAGESPEED_API_KEY` (clé Google Cloud limitée à l'API PageSpeed Insights).
 * Sur la flotte, « Fleet update » le pose sur chaque site depuis le secret GitHub du même nom.
 * Sans clé, l'onglet Vitesse explique comment l'activer et rien n'est envoyé à Google.
 *
 * Google ressert la même mesure pendant environ une minute (constaté le 28/11/2026 : quatre appels
 * à la suite, un seul passage réel). Les passages d'une analyse sont donc espacés : le premier
 * au clic, les suivants par la tâche planifiée (`processSpeedQueue`), qui écarte toute réponse
 * portant l'heure d'un passage déjà enregistré.
 */
import { env, waitUntil } from 'cloudflare:workers';
import type { D1Like } from '#lib/db/d1-adapter.js';
import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/i18n.js';
import { getServerD1, getServerDb } from '#lib/db/server.js';
import { isPublicHost, siteOrigin } from '#lib/server/indexnow.js';
import { isSiteInstance } from '#lib/server/site-loader.js';
import { extractSpeedDetail, extractSpeedFilm, savedMetricsOf, speedReportOf, type SpeedReport } from '#lib/server/speed-report.js';
import {
	SPEED_CATEGORIES,
	SPEED_REPORT_PREFIX,
	SPEED_STRATEGIES,
	isExternalSpeedPath,
	mediaStemOf,
	type SpeedAdvice,
	type SpeedAudit,
	type SpeedCategory,
	type SpeedDetail,
	type SpeedFilm,
	type SpeedHistoryPoint,
	type SpeedMediaIndex,
	type SpeedMetric,
	type SpeedMetricId,
	type SpeedPageMeasure,
	type SpeedStrategy
} from '#lib/types/speed.js';

const ENDPOINT = 'https://pagespeedonline.googleapis.com/pagespeedonline/v5/runPagespeed';
const KEPT_PER_PAGE = 30;
const MAX_ADVICE = 20;
/** Instantanés épinglés par site : chacun garde son rapport brut sans limite de durée. */
export const MAX_PINNED = 20;
/** Passages traités à chaque tour de la tâche planifiée : autant qu'un clic (mobile et ordinateur). */
const QUEUE_BATCH = 2;
/** Tours sans passage nouveau (erreur de Google, mesure resservie) avant d'abandonner. */
const QUEUE_MAX_ATTEMPTS = 5;
const QUEUE_TIMEOUT_MS = 60_000;
/** Deux publications rapprochées de la même page ne relancent pas Google. */
const BACKGROUND_COOLDOWN_MS = 2 * 60_000;

const METRIC_AUDITS: Record<SpeedMetricId, string> = {
	fcp: 'first-contentful-paint',
	lcp: 'largest-contentful-paint',
	tbt: 'total-blocking-time',
	cls: 'cumulative-layout-shift',
	si: 'speed-index'
};

const SCORED_MODES = new Set(['numeric', 'binary', 'metricSavings']);

export type SpeedErrorCode = 'quota' | 'key' | 'unreachable' | 'timeout' | 'failed';

export class SpeedError extends Error {
	constructor(
		readonly code: SpeedErrorCode,
		message: string
	) {
		super(message);
		this.name = 'SpeedError';
	}
}

export function pageSpeedKey(bindings: { PAGESPEED_API_KEY?: unknown } | undefined): string | null {
	const value = bindings?.PAGESPEED_API_KEY;
	return typeof value === 'string' && value.trim() ? value.trim() : null;
}

type LighthouseAudit = {
	title?: string;
	description?: string;
	score?: number | null;
	scoreDisplayMode?: string;
	displayValue?: string;
	numericValue?: number;
	metricSavings?: Record<string, number>;
	details?: { overallSavingsMs?: number; overallSavingsBytes?: number };
};

type LighthouseResult = {
	lighthouseVersion?: string;
	fetchTime?: string;
	runtimeError?: { code?: string; message?: string };
	categories?: Record<string, { score?: number | null; auditRefs?: Array<{ id: string; group?: string }> }>;
	audits?: Record<string, LighthouseAudit>;
};

export type ParsedSpeed = Pick<SpeedAudit, 'scores' | 'metrics' | 'advice' | 'lighthouseVersion'>;

/** Un passage : son résumé, le détail de ses ressources, l'heure de la mesure chez Google et la réponse brute. */
export type SpeedRun = ParsedSpeed & { detail: SpeedDetail; fetchTime: string; report: string };

/** Stockage des rapports bruts : le bucket R2 des médias en production. */
export interface SpeedReportStore {
	get(key: string): Promise<{ text(): Promise<string> } | null>;
	put(key: string, value: string, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
	delete(keys: string[]): Promise<unknown>;
}

export function speedReports(): SpeedReportStore | null {
	return env.MEDIA_BUCKET ?? null;
}

/** Texte simple : lien de documentation final retiré, autres liens Markdown réduits à leur libellé. */
function plainDescription(markdown: string | undefined): string {
	return (markdown ?? '')
		.replace(/\s*\[[^\]]+\]\([^)]*\)\.?\s*$/, '')
		.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
		.replace(/`([^`]+)`/g, '$1')
		.replace(/\s+/g, ' ')
		.trim();
}

function savingsOf(audit: LighthouseAudit): { ms: number; bytes: number } {
	const metric = audit.metricSavings ?? {};
	return {
		ms: Math.round(Math.max(metric.LCP ?? 0, metric.FCP ?? 0, audit.details?.overallSavingsMs ?? 0)),
		bytes: Math.round(audit.details?.overallSavingsBytes ?? 0)
	};
}

export function parseLighthouse(result: LighthouseResult): ParsedSpeed {
	const audits = result.audits ?? {};
	const categories = result.categories ?? {};

	const scores = Object.fromEntries(
		SPEED_CATEGORIES.map((category) => {
			const score = categories[category]?.score;
			return [category, typeof score === 'number' ? Math.round(score * 100) : null];
		})
	) as Record<SpeedCategory, number | null>;

	const metrics: Partial<Record<SpeedMetricId, SpeedMetric>> = {};
	for (const [id, auditId] of Object.entries(METRIC_AUDITS) as Array<[SpeedMetricId, string]>) {
		const audit = audits[auditId];
		if (!audit) continue;
		metrics[id] = {
			value: typeof audit.numericValue === 'number' ? audit.numericValue : null,
			display: audit.displayValue ?? null,
			score: typeof audit.score === 'number' ? audit.score : null
		};
	}

	const advice: SpeedAdvice[] = [];
	const seen = new Set<string>();
	for (const category of SPEED_CATEGORIES) {
		const refs = categories[category]?.auditRefs ?? [];
		// Lighthouse 12 publie chaque conseil deux fois (ancien diagnostic et nouvel « insight ») : on garde les insights.
		const hasInsights = refs.some((ref) => ref.group === 'insights');
		const found: SpeedAdvice[] = [];
		for (const ref of refs) {
			if (seen.has(ref.id) || ref.group === 'metrics' || ref.group === 'hidden') continue;
			if (hasInsights && ref.group === 'diagnostics') continue;
			const audit = audits[ref.id];
			if (!audit || typeof audit.score !== 'number' || audit.score >= 0.9) continue;
			if (!SCORED_MODES.has(audit.scoreDisplayMode ?? '')) continue;
			seen.add(ref.id);
			const savings = savingsOf(audit);
			found.push({
				id: ref.id,
				category,
				title: audit.title ?? ref.id,
				description: plainDescription(audit.description),
				display: audit.displayValue ?? null,
				savingsMs: savings.ms,
				savingsBytes: savings.bytes,
				metrics: savedMetricsOf(audit.metricSavings)
			});
		}
		if (category === 'performance') {
			found.sort((a, b) => b.savingsMs - a.savingsMs || b.savingsBytes - a.savingsBytes);
		}
		advice.push(...found);
	}

	return { scores, metrics, advice: advice.slice(0, MAX_ADVICE), lighthouseVersion: result.lighthouseVersion ?? null };
}

/** Langue des conseils renvoyés par Google : celle de l'administrateur, en portugais d'Europe pour « pt ». */
function pageSpeedLocale(): string {
	const locale = getLocale();
	return locale === 'pt' ? 'pt-PT' : locale;
}

function speedErrorOf(status: number, message: string): SpeedError {
	if (status === 429) {
		return new SpeedError('quota', m.speed_err_quota());
	}
	if (/api key|API_KEY/i.test(message) || status === 403) {
		return new SpeedError('key', m.speed_err_key());
	}
	if (/lighthouse returned error/i.test(message)) {
		return new SpeedError('unreachable', m.speed_err_unreachable());
	}
	return new SpeedError('failed', m.speed_err_status({ status }));
}

export async function runPageSpeed(input: {
	url: string;
	strategy: SpeedStrategy;
	key: string;
	locale?: string;
	signal?: AbortSignal;
	fetchFn?: typeof fetch;
}): Promise<SpeedRun> {
	const query = new URLSearchParams({
		url: input.url,
		strategy: input.strategy.toUpperCase(),
		locale: input.locale ?? pageSpeedLocale(),
		key: input.key
	});
	for (const category of SPEED_CATEGORIES) query.append('category', category.replace('-', '_').toUpperCase());

	let response: Response;
	let report: string;
	try {
		response = await (input.fetchFn ?? fetch)(`${ENDPOINT}?${query}`, { signal: input.signal });
		report = await response.text();
	} catch (cause) {
		if (cause instanceof Error && (cause.name === 'TimeoutError' || cause.name === 'AbortError')) {
			throw new SpeedError('timeout', m.speed_err_timeout());
		}
		throw new SpeedError('failed', m.speed_err_offline());
	}

	const body = jsonOf(report) as { error?: { message?: string }; lighthouseResult?: LighthouseResult & SpeedReport } | null;
	if (!response.ok) throw speedErrorOf(response.status, body?.error?.message ?? '');

	const result = body?.lighthouseResult;
	if (!result) throw new SpeedError('failed', m.speed_err_incomplete());
	if (result.runtimeError?.code && result.runtimeError.code !== 'NO_ERROR') {
		throw new SpeedError('unreachable', m.speed_err_unreachable());
	}
	// Sans l'heure de la mesure, impossible de reconnaître une réponse resservie par Google.
	if (!result.fetchTime) throw new SpeedError('failed', m.speed_err_incomplete());
	return { ...parseLighthouse(result), detail: extractSpeedDetail(result), fetchTime: result.fetchTime, report };
}

function jsonOf(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return null;
	}
}

/** `detail` manque sur les passages enregistrés avant qu'il existe, et sur ceux qu'une analyse close n'a pas retenus. */
type StoredPass = { fetchTime: string; reportKey: string | null; parsed: ParsedSpeed; detail?: SpeedDetail };

type SpeedRow = {
	id: string;
	site_id: string;
	path: string;
	strategy: SpeedStrategy;
	performance: number | null;
	accessibility: number | null;
	best_practices: number | null;
	seo: number | null;
	metrics: string;
	advice: string;
	lighthouse_version: string | null;
	created_at: string;
	runs_target: number;
	passes: string;
	report_key: string | null;
	pinned_label: string | null;
};

function summaryOf(parsed: ParsedSpeed): ParsedSpeed {
	return { scores: parsed.scores, metrics: parsed.metrics, advice: parsed.advice, lighthouseVersion: parsed.lighthouseVersion };
}

function rangeOf(passes: StoredPass[]): SpeedAudit['range'] {
	const scores = passes.map((pass) => pass.parsed.scores.performance).filter((score) => score !== null);
	return passes.length > 1 && scores.length > 0 ? { low: Math.min(...scores), high: Math.max(...scores) } : null;
}

/**
 * Passage médian par la note de performance (LCP le plus lent d'abord à note égale).
 * Avec deux passages, c'est le moins bon : la note affichée ne flatte jamais la page.
 */
function medianPass(passes: StoredPass[]): StoredPass {
	const sorted = [...passes].sort(
		(a, b) =>
			(a.parsed.scores.performance ?? -1) - (b.parsed.scores.performance ?? -1) ||
			(b.parsed.metrics.lcp?.value ?? 0) - (a.parsed.metrics.lcp?.value ?? 0)
	);
	return sorted[Math.floor((sorted.length - 1) / 2)];
}

function auditOf(row: SpeedRow): SpeedAudit {
	const passes = JSON.parse(row.passes) as StoredPass[];
	const median = passes.length > 0 ? medianPass(passes) : null;
	return {
		id: row.id,
		path: row.path,
		strategy: row.strategy,
		scores: {
			performance: row.performance,
			accessibility: row.accessibility,
			'best-practices': row.best_practices,
			seo: row.seo
		},
		metrics: JSON.parse(row.metrics) as SpeedAudit['metrics'],
		advice: JSON.parse(row.advice) as SpeedAdvice[],
		lighthouseVersion: row.lighthouse_version,
		createdAt: row.created_at,
		// Les analyses d'avant les passages multiples n'ont pas de détail : un passage.
		runs: Math.max(passes.length, 1),
		runsTarget: row.runs_target,
		range: rangeOf(passes),
		pinnedLabel: row.pinned_label,
		detail: median?.detail ?? null,
		hasReport: row.report_key !== null
	};
}

function reportKeyOf(siteId: string, auditId: string, pass: number): string {
	return `${SPEED_REPORT_PREFIX}${siteId}/${auditId}/${pass}.json`;
}

async function storeReport(reports: SpeedReportStore | null | undefined, key: string, report: string | undefined): Promise<string | null> {
	if (!reports || !report) return null;
	await reports.put(key, report, { httpMetadata: { contentType: 'application/json' } });
	return key;
}

/** Ne garde que les 30 dernières analyses non épinglées d'une page, et efface les rapports des autres. */
async function pruneSpeedAudits(
	db: D1Like,
	reports: SpeedReportStore | null | undefined,
	page: { siteId: string; path: string; strategy: SpeedStrategy }
): Promise<void> {
	const stale = await db
		.prepare(
			`SELECT id, passes FROM speed_audits
			 WHERE site_id = ? AND path = ? AND strategy = ? AND pinned_label IS NULL
			 ORDER BY created_at DESC LIMIT -1 OFFSET ?`
		)
		.bind(page.siteId, page.path, page.strategy, KEPT_PER_PAGE)
		.all<Pick<SpeedRow, 'id' | 'passes'>>();
	for (const row of stale.results ?? []) {
		const keys = (JSON.parse(row.passes) as StoredPass[]).flatMap((pass) => (pass.reportKey ? [pass.reportKey] : []));
		if (reports && keys.length > 0) await reports.delete(keys);
		await db.prepare('DELETE FROM speed_audits WHERE id = ?').bind(row.id).run();
	}
}

export async function saveSpeedAudit(
	db: D1Like,
	input: {
		siteId: string;
		path: string;
		strategy: SpeedStrategy;
		parsed: ParsedSpeed;
		now: Date;
		/** Heure de la mesure chez Google ; à défaut, celle de l'enregistrement. */
		fetchTime?: string;
		report?: string;
		detail?: SpeedDetail;
		runsTarget?: number;
		reports?: SpeedReportStore | null;
	}
): Promise<SpeedAudit> {
	const { siteId, path, strategy } = input;
	const parsed = summaryOf(input.parsed);
	const id = crypto.randomUUID();
	const createdAt = input.now.toISOString();
	const reportKey = await storeReport(input.reports, reportKeyOf(siteId, id, 1), input.report);
	const passes: StoredPass[] = [{ fetchTime: input.fetchTime ?? createdAt, reportKey, parsed, detail: input.detail }];
	const runsTarget = input.runsTarget ?? 1;
	try {
		await db
			.prepare(
				`INSERT INTO speed_audits
				 (id, site_id, path, strategy, performance, accessibility, best_practices, seo, metrics, advice,
				  lighthouse_version, created_at, runs_target, passes, report_key)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
			)
			.bind(
				id,
				siteId,
				path,
				strategy,
				parsed.scores.performance,
				parsed.scores.accessibility,
				parsed.scores['best-practices'],
				parsed.scores.seo,
				JSON.stringify(parsed.metrics),
				JSON.stringify(parsed.advice),
				parsed.lighthouseVersion,
				createdAt,
				runsTarget,
				JSON.stringify(passes),
				reportKey
			)
			.run();
	} catch (cause) {
		// La ligne n'existe pas : son rapport ne serait plus jamais retrouvé.
		if (input.reports && reportKey) await input.reports.delete([reportKey]);
		throw cause;
	}
	await pruneSpeedAudits(db, input.reports, { siteId, path, strategy });
	return {
		id,
		path,
		strategy,
		...parsed,
		createdAt,
		runs: 1,
		runsTarget,
		range: null,
		pinnedLabel: null,
		detail: input.detail ?? null,
		hasReport: reportKey !== null
	};
}

export type SpeedPassOutcome = 'added' | 'complete' | 'duplicate' | 'missing';

/**
 * Repose les notes d'une analyse sur son passage médian. `settled` : plus aucun passage à venir,
 * seuls le rapport et le détail du passage médian sont gardés et le nombre visé devient le nombre fait.
 */
async function writePasses(
	db: D1Like,
	reports: SpeedReportStore | null | undefined,
	auditId: string,
	passes: StoredPass[],
	settled: boolean
): Promise<void> {
	const median = medianPass(passes);
	if (settled) {
		const dropped = passes.flatMap((pass) => (pass !== median && pass.reportKey ? [pass.reportKey] : []));
		if (reports && dropped.length > 0) await reports.delete(dropped);
		for (const pass of passes) {
			if (pass === median) continue;
			pass.reportKey = null;
			delete pass.detail;
		}
	}
	await db
		.prepare(
			`UPDATE speed_audits
			 SET performance = ?, accessibility = ?, best_practices = ?, seo = ?, metrics = ?, advice = ?,
			     lighthouse_version = ?, passes = ?, report_key = ?, runs_target = CASE WHEN ? THEN ? ELSE runs_target END
			 WHERE id = ?`
		)
		.bind(
			median.parsed.scores.performance,
			median.parsed.scores.accessibility,
			median.parsed.scores['best-practices'],
			median.parsed.scores.seo,
			JSON.stringify(median.parsed.metrics),
			JSON.stringify(median.parsed.advice),
			median.parsed.lighthouseVersion,
			JSON.stringify(passes),
			median.reportKey,
			settled ? 1 : 0,
			passes.length,
			auditId
		)
		.run();
}

/**
 * Ajoute un passage à une analyse et repose ses notes sur le passage médian.
 * `duplicate` : Google a resservi une mesure déjà enregistrée, rien n'est compté.
 * Une fois tous les passages faits, seul le rapport du passage médian est gardé.
 */
export async function addSpeedPass(
	db: D1Like,
	input: { auditId: string; run: SpeedRun; reports?: SpeedReportStore | null }
): Promise<SpeedPassOutcome> {
	const row = await db.prepare('SELECT * FROM speed_audits WHERE id = ?').bind(input.auditId).first<SpeedRow>();
	if (!row) return 'missing';
	const passes = JSON.parse(row.passes) as StoredPass[];
	if (passes.length >= row.runs_target) return 'complete';
	if (passes.some((pass) => pass.fetchTime === input.run.fetchTime)) return 'duplicate';

	const reportKey = await storeReport(input.reports, reportKeyOf(row.site_id, row.id, passes.length + 1), input.run.report);
	passes.push({ fetchTime: input.run.fetchTime, reportKey, parsed: summaryOf(input.run), detail: input.run.detail });
	const complete = passes.length >= row.runs_target;
	await writePasses(db, input.reports, row.id, passes, complete);
	return complete ? 'complete' : 'added';
}

/**
 * Clôt une analyse dont les passages restants ne viendront pas (abandon après plusieurs échecs) :
 * elle n'annonce plus de passages à venir et sa note est la médiane de ceux qui ont été faits.
 */
export async function settleSpeedAudit(db: D1Like, auditId: string, reports?: SpeedReportStore | null): Promise<void> {
	const row = await db.prepare('SELECT passes FROM speed_audits WHERE id = ?').bind(auditId).first<Pick<SpeedRow, 'passes'>>();
	if (!row) return;
	const passes = JSON.parse(row.passes) as StoredPass[];
	if (passes.length > 0) await writePasses(db, reports, auditId, passes, true);
}

/**
 * Relit le rapport gardé d'une analyse : le film du chargement, et le détail des ressources
 * (utile aux analyses enregistrées avant qu'il soit gardé en base). `null` sans rapport lisible.
 */
export async function readSpeedReport(
	db: D1Like,
	reports: SpeedReportStore | null | undefined,
	siteId: string,
	auditId: string
): Promise<{ detail: SpeedDetail; film: SpeedFilm } | null> {
	const row = await db
		.prepare('SELECT report_key FROM speed_audits WHERE site_id = ? AND id = ?')
		.bind(siteId, auditId)
		.first<Pick<SpeedRow, 'report_key'>>();
	if (!reports || !row?.report_key) return null;
	const stored = await reports.get(row.report_key);
	const report = stored ? speedReportOf(await stored.text()) : null;
	return report ? { detail: extractSpeedDetail(report), film: extractSpeedFilm(report) } : null;
}

/** D1 accepte 100 paramètres par requête : 40 fichiers par lot, deux bornes chacun. */
const MEDIA_QUERY_SIZE = 40;
const MAX_MEDIA_LOOKUPS = 120;
const R2_ROUTE = '/r2/';

/**
 * Fichiers de la médiathèque derrière les images d'un détail d'analyse : un original et ses tailles
 * réduites sont reconnus par leur chemin commun (`mediaStemOf`).
 *
 * Recherche par bornes sur `filename` (`site/uuid.` inclus, `site/uuid/` exclu), jamais par LIKE :
 * D1 refuse un motif de plus de 50 octets, et un chemin de médiathèque en fait 80.
 */
export async function speedMediaIndex(db: D1Like, siteId: string, details: Array<SpeedDetail | null>): Promise<SpeedMediaIndex> {
	const stems = new Set<string>();
	for (const detail of details) {
		if (!detail) continue;
		const urls = [...detail.requests.map((request) => request.url), ...detail.findings.flatMap((finding) => finding.resources.map((resource) => resource.url))];
		for (const url of urls) {
			const stem = url ? mediaStemOf(url) : null;
			if (stem && stems.size < MAX_MEDIA_LOOKUPS) stems.add(stem);
		}
	}
	const wanted = [...stems];
	const index: SpeedMediaIndex = {};
	for (let start = 0; start < wanted.length; start += MEDIA_QUERY_SIZE) {
		const keys = wanted.slice(start, start + MEDIA_QUERY_SIZE).map((stem) => stem.slice(R2_ROUTE.length));
		const { results } = await db
			.prepare(`SELECT url, original_name FROM media WHERE site_id = ? AND (${keys.map(() => '(filename >= ? AND filename < ?)').join(' OR ')})`)
			.bind(siteId, ...keys.flatMap((key) => [`${key}.`, `${key}/`]))
			.all<{ url: string; original_name: string }>();
		for (const row of results ?? []) {
			const stem = mediaStemOf(row.url);
			if (stem && stems.has(stem)) index[stem] = { name: row.original_name };
		}
	}
	return index;
}

export async function latestSpeedAudits(
	db: D1Like,
	siteId: string,
	path: string
): Promise<Partial<Record<SpeedStrategy, SpeedAudit>>> {
	const rows = await db
		.prepare(
			`SELECT * FROM speed_audits a
			 WHERE site_id = ? AND path = ? AND created_at = (
			   SELECT MAX(created_at) FROM speed_audits b
			   WHERE b.site_id = a.site_id AND b.path = a.path AND b.strategy = a.strategy
			 )`
		)
		.bind(siteId, path)
		.all<SpeedRow>();
	return Object.fromEntries((rows.results ?? []).map((row) => [row.strategy, auditOf(row)]));
}

export async function speedHistory(db: D1Like, siteId: string, path: string): Promise<SpeedHistoryPoint[]> {
	const rows = await db
		.prepare(
			`SELECT strategy, performance, passes, created_at FROM speed_audits
			 WHERE site_id = ? AND path = ? ORDER BY created_at`
		)
		.bind(siteId, path)
		.all<Pick<SpeedRow, 'strategy' | 'performance' | 'passes' | 'created_at'>>();
	return (rows.results ?? []).map((row) => ({
		strategy: row.strategy,
		performance: row.performance,
		bytes: totalBytesOf(row.passes),
		createdAt: row.created_at
	}));
}

/** Poids transféré du passage médian d'une analyse ; `null` si son détail n'a pas été enregistré. */
function totalBytesOf(storedPasses: string): number | null {
	const passes = JSON.parse(storedPasses) as StoredPass[];
	const total = passes.length > 0 ? medianPass(passes).detail?.weights.find((weight) => weight.type === 'total') : undefined;
	return total?.bytes ?? null;
}

/**
 * Dernière mesure de chaque page du site, par appareil : les quatre notes, les mesures du labo et
 * le poids transféré (celui du passage médian, quand son détail est enregistré). Sert au tableau
 * de bord du site.
 */
export async function latestSpeedSummaries(db: D1Like, siteId: string): Promise<Map<string, Partial<Record<SpeedStrategy, SpeedPageMeasure>>>> {
	const rows = await db
		.prepare(
			`SELECT path, strategy, performance, accessibility, best_practices, seo, metrics, passes, created_at FROM speed_audits a
			 WHERE site_id = ? AND created_at = (
			   SELECT MAX(created_at) FROM speed_audits b
			   WHERE b.site_id = a.site_id AND b.path = a.path AND b.strategy = a.strategy
			 )`
		)
		.bind(siteId)
		.all<Pick<SpeedRow, 'path' | 'strategy' | 'performance' | 'accessibility' | 'best_practices' | 'seo' | 'metrics' | 'passes' | 'created_at'>>();
	const summaries = new Map<string, Partial<Record<SpeedStrategy, SpeedPageMeasure>>>();
	for (const row of rows.results ?? []) {
		const metrics = JSON.parse(row.metrics) as SpeedAudit['metrics'];
		const displays = Object.fromEntries(Object.entries(metrics).flatMap(([id, metric]) => (metric?.display ? [[id, metric.display]] : [])));
		const page = summaries.get(row.path) ?? {};
		page[row.strategy] = {
			scores: { performance: row.performance, accessibility: row.accessibility, 'best-practices': row.best_practices, seo: row.seo },
			metrics: displays as SpeedPageMeasure['metrics'],
			bytes: totalBytesOf(row.passes),
			measuredAt: row.created_at
		};
		summaries.set(row.path, page);
	}
	return summaries;
}

/**
 * Pages à mesurer en priorité : l'accueil, puis les plus vues (`viewRank` : rang par pages vues,
 * 0 pour la plus vue), puis les autres par ordre alphabétique. Stable d'un clic à l'autre.
 */
export function mainSpeedPaths(paths: string[], viewRank: Map<string, number>, limit: number): string[] {
	const rank = (path: string) => (path === '/' ? -1 : (viewRank.get(path) ?? Number.MAX_SAFE_INTEGER));
	return [...new Set(paths)].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b)).slice(0, limit);
}

/** Mesures de ce site encore en file : la tâche planifiée les fait deux par deux. */
export async function speedQueueSize(db: D1Like, siteId: string): Promise<number> {
	const row = await db.prepare('SELECT COUNT(*) AS total FROM speed_queue WHERE site_id = ?').bind(siteId).first<{ total: number }>();
	return row?.total ?? 0;
}

/**
 * Met en file une mesure d'un passage, en mobile et sur ordinateur, pour chaque page donnée, sauf
 * pour un appareil déjà mesuré depuis `freshSince` : la clé Google est partagée, rien n'est
 * remesuré pour rien. Rend le nombre de mesures réellement mises en file.
 */
export async function queueSpeedAudits(
	db: D1Like,
	input: { siteId: string; origin: string; paths: string[]; locale?: string; now: Date; freshSince: Date }
): Promise<number> {
	const measured = await latestSpeedSummaries(db, input.siteId);
	const fresh = input.freshSince.toISOString();
	const locale = input.locale ?? pageSpeedLocale();
	let queued = 0;
	for (const path of input.paths) {
		for (const strategy of SPEED_STRATEGIES) {
			const last = measured.get(path)?.[strategy]?.measuredAt;
			if (last && last >= fresh) continue;
			await enqueueSpeedPass(db, { siteId: input.siteId, path, strategy, auditId: null, url: new URL(path, input.origin).href, locale, now: input.now });
			queued += 1;
		}
	}
	return queued;
}

/** Instantanés épinglés d'une page, du plus récent au plus ancien. */
export async function pinnedSpeedAudits(db: D1Like, siteId: string, path: string): Promise<SpeedAudit[]> {
	const rows = await db
		.prepare(
			`SELECT * FROM speed_audits
			 WHERE site_id = ? AND path = ? AND pinned_label IS NOT NULL ORDER BY created_at DESC, strategy DESC`
		)
		.bind(siteId, path)
		.all<SpeedRow>();
	return (rows.results ?? []).map(auditOf);
}

/**
 * Épingle la dernière analyse d'une page (mobile et ordinateur) sous un nom : elle échappe à la
 * limite des 30 analyses et garde son rapport brut.
 */
export async function pinSpeedAudits(db: D1Like, siteId: string, path: string, label: string): Promise<'pinned' | 'none' | 'limit'> {
	const latest = Object.values(await latestSpeedAudits(db, siteId, path));
	if (latest.length === 0) return 'none';
	const pinned = await db
		.prepare('SELECT COUNT(*) AS total FROM speed_audits WHERE site_id = ? AND pinned_label IS NOT NULL')
		.bind(siteId)
		.first<{ total: number }>();
	// Un instantané compte deux lignes : mobile et ordinateur.
	if (latest.every((audit) => audit.pinnedLabel === null) && (pinned?.total ?? 0) >= MAX_PINNED * SPEED_STRATEGIES.length) return 'limit';
	for (const audit of latest) {
		await db.prepare('UPDATE speed_audits SET pinned_label = ? WHERE site_id = ? AND id = ?').bind(label, siteId, audit.id).run();
	}
	return 'pinned';
}

export async function unpinSpeedAudit(db: D1Like, siteId: string, auditId: string): Promise<void> {
	await db.prepare('UPDATE speed_audits SET pinned_label = NULL WHERE site_id = ? AND id = ?').bind(siteId, auditId).run();
}

/** Adresses externes déjà mesurées pour ce site (ancien site avant une bascule, par exemple). */
export async function externalSpeedPaths(db: D1Like, siteId: string): Promise<string[]> {
	const rows = await db
		.prepare(`SELECT DISTINCT path FROM speed_audits WHERE site_id = ? AND path LIKE 'http%' ORDER BY path`)
		.bind(siteId)
		.all<{ path: string }>();
	return (rows.results ?? []).map((row) => row.path).filter(isExternalSpeedPath);
}

/** Adresses du site qui portent au moins une mesure : ce qu'on peut placer dans une comparaison. */
export async function measuredSpeedPaths(db: D1Like, siteId: string): Promise<Set<string>> {
	const rows = await db.prepare('SELECT DISTINCT path FROM speed_audits WHERE site_id = ?').bind(siteId).all<{ path: string }>();
	return new Set((rows.results ?? []).map((row) => row.path));
}

/** Écart au plus entre les deux appareils d'un même épinglage : leurs analyses se suivent de près. */
const SNAPSHOT_SPAN_MS = 3_600_000;

/** Instantanés épinglés du site : un par nom et par adresse, du plus récent au plus ancien. */
export async function speedSnapshots(db: D1Like, siteId: string): Promise<Array<{ path: string; label: string }>> {
	const rows = await db
		.prepare(
			`SELECT path, pinned_label AS label, MAX(created_at) AS latest FROM speed_audits
			 WHERE site_id = ? AND pinned_label IS NOT NULL GROUP BY path, pinned_label ORDER BY latest DESC`
		)
		.bind(siteId)
		.all<{ path: string; label: string }>();
	return (rows.results ?? []).map((row) => ({ path: row.path, label: row.label }));
}

/** Mesures d'un instantané épinglé, par appareil (la plus récente si le nom a servi deux fois). */
export async function snapshotSpeedAudits(db: D1Like, siteId: string, path: string, label: string): Promise<Partial<Record<SpeedStrategy, SpeedAudit>>> {
	const audits = (await pinnedSpeedAudits(db, siteId, path)).filter((audit) => audit.pinnedLabel === label);
	const byStrategy: Partial<Record<SpeedStrategy, SpeedAudit>> = {};
	// `pinnedSpeedAudits` rend le plus récent d'abord. Un nom qui a servi deux fois désigne son dernier
	// épinglage : une mesure d'un épinglage plus ancien n'est jamais mêlée à celle de l'autre appareil.
	const newest = audits[0] ? new Date(audits[0].createdAt).getTime() : 0;
	for (const audit of audits) {
		if (newest - new Date(audit.createdAt).getTime() <= SNAPSHOT_SPAN_MS) byStrategy[audit.strategy] ??= audit;
	}
	return byStrategy;
}

/** Chemins qui portent un instantané épinglé : ils restent consultables une fois la page retirée. */
export async function pinnedSpeedPaths(db: D1Like, siteId: string): Promise<string[]> {
	const rows = await db
		.prepare('SELECT DISTINCT path FROM speed_audits WHERE site_id = ? AND pinned_label IS NOT NULL ORDER BY path')
		.bind(siteId)
		.all<{ path: string }>();
	return (rows.results ?? []).map((row) => row.path);
}

/**
 * Réserve une mesure d'adresse externe avant d'appeler Google : `false` si le site a déjà atteint
 * `limit` sur la dernière heure. La réservation compte même si la mesure échoue ensuite, sinon une
 * adresse injoignable permettrait de consommer la clé partagée sans limite.
 */
export async function reserveExternalSpeed(db: D1Like, siteId: string, limit: number, now: Date): Promise<boolean> {
	const id = crypto.randomUUID();
	const hourAgo = new Date(now.getTime() - 3_600_000).toISOString();
	await db.prepare('DELETE FROM speed_external_log WHERE created_at < ?').bind(hourAgo).run();
	await db.prepare('INSERT INTO speed_external_log (id, site_id, created_at) VALUES (?, ?, ?)').bind(id, siteId, now.toISOString()).run();
	const row = await db
		.prepare('SELECT COUNT(*) AS total FROM speed_external_log WHERE site_id = ? AND created_at >= ?')
		.bind(siteId, hourAgo)
		.first<{ total: number }>();
	if ((row?.total ?? 0) <= limit) return true;
	await db.prepare('DELETE FROM speed_external_log WHERE id = ?').bind(id).run();
	return false;
}

type QueueRow = {
	id: string;
	site_id: string;
	path: string;
	strategy: SpeedStrategy;
	audit_id: string;
	url: string;
	locale: string;
	attempts: number;
	created_at: string;
};

/**
 * Inscrit un passage à faire. Le même déjà en attente est seulement redaté : une page republiée
 * pendant sa mesure est ainsi mesurée à nouveau (voir `processSpeedQueue`).
 */
async function enqueueSpeedPass(
	db: D1Like,
	job: { siteId: string; path: string; strategy: SpeedStrategy; auditId: string | null; url: string; locale: string; now: Date }
): Promise<void> {
	await db
		.prepare(
			`INSERT INTO speed_queue (id, site_id, path, strategy, audit_id, url, locale, attempts, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
			 ON CONFLICT (site_id, path, strategy, audit_id) DO UPDATE SET created_at = excluded.created_at, url = excluded.url`
		)
		.bind(crypto.randomUUID(), job.siteId, job.path, job.strategy, job.auditId ?? '', job.url, job.locale, job.now.toISOString())
		.run();
}

/**
 * Premier passage en mobile et sur ordinateur, en parallèle ; enregistre ce qui a réussi.
 * Avec `runsTarget` supérieur à 1, les passages suivants sont inscrits pour la tâche planifiée.
 * `path` est un chemin du site, ou une adresse complète pour une mesure externe.
 */
export async function analyzeSpeed(input: {
	db: D1Like;
	siteId: string;
	origin: string;
	path: string;
	key: string;
	runsTarget?: number;
	reports?: SpeedReportStore | null;
	locale?: string;
	signal?: AbortSignal;
	now?: () => Date;
	fetchFn?: typeof fetch;
}): Promise<{ audits: SpeedAudit[]; errors: SpeedError[] }> {
	const url = new URL(input.path, input.origin).href;
	const locale = input.locale ?? pageSpeedLocale();
	const runsTarget = input.runsTarget ?? 1;
	const outcomes = await Promise.allSettled(
		SPEED_STRATEGIES.map(async (strategy) => {
			const run = await runPageSpeed({ url, strategy, key: input.key, locale, signal: input.signal, fetchFn: input.fetchFn });
			const now = input.now?.() ?? new Date();
			const audit = await saveSpeedAudit(input.db, {
				siteId: input.siteId,
				path: input.path,
				strategy,
				parsed: run,
				fetchTime: run.fetchTime,
				report: run.report,
				detail: run.detail,
				runsTarget,
				reports: input.reports,
				now
			});
			if (runsTarget === 1) return audit;
			try {
				await enqueueSpeedPass(input.db, { siteId: input.siteId, path: input.path, strategy, auditId: audit.id, url, locale, now });
			} catch (cause) {
				// Sans inscription, personne ne ferait les passages suivants : l'analyse reste à un passage, et le dit.
				console.error('[pagespeed] inscription des passages suivants', input.path, strategy, cause);
				await settleSpeedAudit(input.db, audit.id, input.reports);
				return { ...audit, runsTarget: 1 };
			}
			return audit;
		})
	);
	const audits: SpeedAudit[] = [];
	const errors: SpeedError[] = [];
	for (const outcome of outcomes) {
		if (outcome.status === 'fulfilled') audits.push(outcome.value);
		else errors.push(outcome.reason instanceof SpeedError ? outcome.reason : new SpeedError('failed', m.speed_err_failed()));
	}
	return { audits, errors };
}

/**
 * Tâche planifiée : fait les passages en attente, ceux d'une analyse lancée à la main d'abord,
 * puis les analyses après publication. Un passage en échec (erreur de Google, mesure resservie,
 * panne du stockage) est retenté au tour suivant, cinq fois au plus ; à l'abandon, l'analyse est
 * close sur les passages déjà faits. L'échec d'un passage n'empêche jamais les autres.
 */
export async function processSpeedQueue(input: {
	db: D1Like;
	key: string;
	reports?: SpeedReportStore | null;
	now?: () => Date;
	fetchFn?: typeof fetch;
}): Promise<{ done: number; waiting: number; dropped: number }> {
	const { db } = input;
	const jobs = await db
		.prepare(`SELECT * FROM speed_queue ORDER BY audit_id = '', created_at LIMIT ?`)
		.bind(QUEUE_BATCH)
		.all<QueueRow>();
	const report = { done: 0, waiting: 0, dropped: 0 };

	const runJob = async (job: QueueRow): Promise<'finished' | 'progress' | 'retry'> => {
		try {
			const run = await runPageSpeed({
				url: job.url,
				strategy: job.strategy,
				key: input.key,
				locale: job.locale,
				signal: AbortSignal.timeout(QUEUE_TIMEOUT_MS),
				fetchFn: input.fetchFn
			});
			if (job.audit_id) {
				const outcome = await addSpeedPass(db, { auditId: job.audit_id, run, reports: input.reports });
				return outcome === 'added' ? 'progress' : outcome === 'duplicate' ? 'retry' : 'finished';
			}
			await saveSpeedAudit(db, {
				siteId: job.site_id,
				path: job.path,
				strategy: job.strategy,
				parsed: run,
				fetchTime: run.fetchTime,
				report: run.report,
				detail: run.detail,
				reports: input.reports,
				now: input.now?.() ?? new Date()
			});
			return 'finished';
		} catch (cause) {
			// Toute erreur compte comme un tour sans progrès : une ligne qui échoue toujours finit abandonnée, jamais bloquante.
			console.error('[pagespeed] passage en attente', job.path, job.strategy, cause instanceof SpeedError ? `${cause.code} ${cause.message}` : cause);
			return 'retry';
		}
	};

	const outcomes = await Promise.allSettled(
		(jobs.results ?? []).map(async (job) => {
			const state = await runJob(job);
			if (state === 'finished') {
				// Seulement si la ligne n'a pas été redatée entre-temps : une page republiée pendant sa mesure reste à mesurer.
				await db.prepare('DELETE FROM speed_queue WHERE id = ? AND created_at = ?').bind(job.id, job.created_at).run();
				report.done += 1;
			} else if (state === 'retry' && job.attempts + 1 >= QUEUE_MAX_ATTEMPTS) {
				await db.prepare('DELETE FROM speed_queue WHERE id = ?').bind(job.id).run();
				if (job.audit_id) await settleSpeedAudit(db, job.audit_id, input.reports);
				report.dropped += 1;
			} else {
				// Un passage ajouté remet le compteur à zéro : seuls les tours sans progrès sont comptés.
				await db
					.prepare('UPDATE speed_queue SET attempts = ? WHERE id = ?')
					.bind(state === 'progress' ? 0 : job.attempts + 1, job.id)
					.run();
				report.waiting += 1;
			}
		})
	);
	for (const outcome of outcomes) {
		if (outcome.status === 'rejected') console.error('[pagespeed] file d’attente', outcome.reason);
	}
	return report;
}

/** Après la publication d'une page : inscrit une analyse d'un passage, faite par la tâche planifiée. */
export function scheduleSpeedAudit(siteId: string, requestOrigin: string, path: string | null): void {
	const db = getServerD1();
	const key = pageSpeedKey(env);
	if (!db || !key || !path || !isSiteInstance()) return;
	const locale = pageSpeedLocale();

	const task = (async () => {
		const site = await getServerDb().getSite(siteId);
		if (!site) return;
		const origin = siteOrigin(site, requestOrigin);
		if (!isPublicHost(new URL(origin).hostname)) return;
		const recent = await db
			.prepare('SELECT MAX(created_at) AS last FROM speed_audits WHERE site_id = ? AND path = ?')
			.bind(siteId, path)
			.first<{ last: string | null }>();
		if (recent?.last && Date.now() - new Date(recent.last).getTime() < BACKGROUND_COOLDOWN_MS) return;
		const url = new URL(path, origin).href;
		const now = new Date();
		for (const strategy of SPEED_STRATEGIES) {
			await enqueueSpeedPass(db, { siteId, path, strategy, auditId: null, url, locale, now });
		}
	})().catch((cause) => console.error('[pagespeed] analyse après publication', cause));
	waitUntil(task);
}
