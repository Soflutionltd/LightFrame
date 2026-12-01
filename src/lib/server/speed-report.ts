/**
 * LIGHTFRAME - Vitesse : ce que le rapport brut de Lighthouse dit des ressources de la page.
 *
 * Lecture pure d'un `lighthouseResult` (PageSpeed Insights v5, forme relevée sur Lighthouse 13.6.0) :
 * cascade des requêtes, poids par type, défauts rattachés aux fichiers qui les causent, élément
 * LCP, film du chargement. Aucune dépendance au CMS : le même code lit le rapport de n'importe
 * quel site.
 */
import {
	SPEED_RESOURCE_TYPES,
	SPEED_SAVED_METRICS,
	type SpeedChainLink,
	type SpeedDetail,
	type SpeedFilm,
	type SpeedFinding,
	type SpeedFindingResource,
	type SpeedLcp,
	type SpeedMilestone,
	type SpeedRequest,
	type SpeedResourceType,
	type SpeedSavedMetric,
	type SpeedWeight
} from '#lib/types/speed.js';

/** Bornes du détail enregistré en base avec chaque passage : quelques kilo-octets pour une page courante. */
const MAX_REQUESTS = 150;
const MAX_FINDINGS = 12;
const MAX_RESOURCES = 25;
const MAX_URL_LENGTH = 400;
const MAX_LABEL_LENGTH = 120;
const MAX_FRAMES = 12;
const MAX_CHAIN_LINKS = 40;
const MAX_CHAIN_DEPTH = 8;

const SCORED_MODES = new Set(['numeric', 'binary', 'metricSavings']);

type ReportItem = Record<string, unknown>;

type ReportAudit = {
	title?: string;
	score?: number | null;
	scoreDisplayMode?: string;
	metricSavings?: Record<string, number>;
	details?: { type?: string; data?: unknown; items?: unknown; debugData?: unknown };
};

export type SpeedReport = {
	audits?: Record<string, ReportAudit>;
	categories?: Record<string, { auditRefs?: Array<{ id: string; group?: string }> }>;
	entities?: Array<{ name?: string; isFirstParty?: boolean }>;
};

const WEIGHT_TYPES = new Set<string>([...SPEED_RESOURCE_TYPES, 'total', 'third-party']);

/** Types de requête de Chrome (`Document`, `XHR`, `Fetch`…) ramenés aux familles du poids par type. */
function resourceTypeOf(raw: unknown): SpeedResourceType {
	const name = typeof raw === 'string' ? raw.toLowerCase() : '';
	return (SPEED_RESOURCE_TYPES as readonly string[]).includes(name) ? (name as SpeedResourceType) : 'other';
}

function itemsOf(audit: ReportAudit | undefined): ReportItem[] {
	const items = audit?.details?.items;
	return Array.isArray(items) ? items.filter((item): item is ReportItem => typeof item === 'object' && item !== null) : [];
}

function numberOf(value: unknown): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function textOf(value: unknown, max: number): string | null {
	if (typeof value !== 'string') return null;
	const text = value.replace(/\s+/g, ' ').trim();
	return text ? text.slice(0, max) : null;
}

/** Une image intégrée (`data:`) n'a pas d'adresse utile : seul son type est gardé. */
function urlOf(value: unknown): string | null {
	if (typeof value !== 'string' || !value) return null;
	if (value.startsWith('data:')) return value.slice(0, value.indexOf(';') > 0 ? value.indexOf(';') : 32);
	return value.slice(0, MAX_URL_LENGTH);
}

function requestsOf(report: SpeedReport): SpeedRequest[] {
	const firstParty = new Set((report.entities ?? []).filter((entity) => entity.isFirstParty).map((entity) => entity.name));
	const requests: SpeedRequest[] = [];
	for (const item of itemsOf(report.audits?.['network-requests'])) {
		const url = urlOf(item.url);
		if (!url) continue;
		const start = numberOf(item.networkRequestTime);
		requests.push({
			url,
			type: resourceTypeOf(item.resourceType),
			start: Math.round(start),
			end: Math.round(Math.max(numberOf(item.networkEndTime), start)),
			bytes: Math.round(numberOf(item.transferSize)),
			status: Math.round(numberOf(item.statusCode)),
			// Sans liste d'entités, rien ne permet de dire qu'une requête est tierce.
			thirdParty: firstParty.size > 0 && typeof item.entity === 'string' && !firstParty.has(item.entity)
		});
	}
	return requests.sort((a, b) => a.start - b.start).slice(0, MAX_REQUESTS);
}

function weightsOf(report: SpeedReport): SpeedWeight[] {
	const weights: SpeedWeight[] = [];
	for (const item of itemsOf(report.audits?.['resource-summary'])) {
		const type = typeof item.resourceType === 'string' ? item.resourceType : '';
		if (!WEIGHT_TYPES.has(type)) continue;
		weights.push({
			type: type as SpeedWeight['type'],
			requests: Math.round(numberOf(item.requestCount)),
			bytes: Math.round(numberOf(item.transferSize))
		});
	}
	return weights;
}

/** Mesures qu'un audit dit pouvoir améliorer, d'après ses gains estimés (clés de `metricSavings`). */
export function savedMetricsOf(savings: Record<string, number> | undefined): SpeedSavedMetric[] {
	return SPEED_SAVED_METRICS.filter((metric) => savings !== undefined && metric in savings);
}

function resourceOf(item: ReportItem): SpeedFindingResource | null {
	const url = urlOf(item.url);
	const node = typeof item.node === 'object' && item.node !== null ? (item.node as ReportItem) : null;
	const label = textOf(node?.nodeLabel, MAX_LABEL_LENGTH) ?? textOf(item.entity, MAX_LABEL_LENGTH);
	if (!url && !label) return null;
	return {
		url,
		label,
		bytes: Math.round(numberOf(item.totalBytes) || numberOf(item.transferSize)),
		savedBytes: Math.round(numberOf(item.wastedBytes)),
		savedMs: Math.round(numberOf(item.wastedMs))
	};
}

/**
 * Défauts de performance dont Lighthouse nomme les ressources. Même seuil que les conseils
 * (`parseLighthouse`) : une note sous 0,9 sur un audit noté. Les audits d'information
 * (liste des requêtes, poids total) ont une note de 1 et ne sont donc jamais pris.
 */
function findingsOf(report: SpeedReport): SpeedFinding[] {
	const audits = report.audits ?? {};
	const refs = report.categories?.performance?.auditRefs ?? [];
	// Lighthouse 12 et suivants publient chaque défaut deux fois : on garde les « insights ».
	const hasInsights = refs.some((ref) => ref.group === 'insights');
	const findings: SpeedFinding[] = [];
	const seen = new Set<string>();
	for (const ref of refs) {
		if (seen.has(ref.id) || ref.group === 'metrics' || ref.group === 'hidden') continue;
		if (hasInsights && ref.group === 'diagnostics') continue;
		const audit = audits[ref.id];
		if (!audit || typeof audit.score !== 'number' || audit.score >= 0.9) continue;
		if (!SCORED_MODES.has(audit.scoreDisplayMode ?? '')) continue;
		seen.add(ref.id);
		const resources = itemsOf(audit)
			.map(resourceOf)
			.filter((resource): resource is SpeedFindingResource => resource !== null)
			.sort((a, b) => b.savedMs - a.savedMs || b.savedBytes - a.savedBytes)
			.slice(0, MAX_RESOURCES);
		if (resources.length > 0) findings.push({ id: ref.id, title: audit.title ?? ref.id, resources, metrics: savedMetricsOf(audit.metricSavings) });
	}
	const total = (finding: SpeedFinding, field: 'savedMs' | 'savedBytes') =>
		finding.resources.reduce((sum, resource) => sum + resource[field], 0);
	return findings
		.sort((a, b) => total(b, 'savedMs') - total(a, 'savedMs') || total(b, 'savedBytes') - total(a, 'savedBytes'))
		.slice(0, MAX_FINDINGS);
}

function lcpOf(report: SpeedReport): SpeedLcp | null {
	const sections = itemsOf(report.audits?.['lcp-breakdown-insight']);
	if (sections.length === 0) return null;
	const node = sections.find((section) => section.type === 'node');
	const table = sections.find((section) => section.type === 'table');
	const rows = Array.isArray(table?.items) ? (table.items as ReportItem[]) : [];
	const phases = rows.flatMap((row) => {
		const id = textOf(row.subpart, 60);
		return id ? [{ id, label: textOf(row.label, MAX_LABEL_LENGTH) ?? id, ms: Math.round(numberOf(row.duration)) }] : [];
	});
	const element = textOf(node?.nodeLabel, MAX_LABEL_LENGTH) ?? textOf(node?.snippet, MAX_LABEL_LENGTH);
	return element || phases.length > 0 ? { element, phases } : null;
}

/** Jalons du chargement, lus dans les mesures de Lighthouse ; un jalon absent du rapport est omis. */
function milestonesOf(report: SpeedReport): SpeedMilestone[] {
	const metrics = itemsOf(report.audits?.metrics)[0] ?? {};
	const sources: Array<[SpeedMilestone['id'], string]> = [
		['ttfb', 'timeToFirstByte'],
		['fcp', 'firstContentfulPaint'],
		['lcp', 'largestContentfulPaint'],
		['tti', 'interactive'],
		['load', 'observedLoad']
	];
	return sources.flatMap(([id, key]) => (typeof metrics[key] === 'number' ? [{ id, ms: Math.round(numberOf(metrics[key])) }] : []));
}

function timingsOf(report: SpeedReport): SpeedDetail['timings'] {
	const debug = report.audits?.['document-latency-insight']?.details?.debugData;
	if (typeof debug !== 'object' || debug === null) return undefined;
	const data = debug as ReportItem;
	// Une durée absente n'est pas une durée nulle : sans les deux mesures, rien n'est affiché.
	if (typeof data.redirectDuration !== 'number' || typeof data.serverResponseTime !== 'number') return undefined;
	return { redirectMs: Math.round(data.redirectDuration), serverMs: Math.round(data.serverResponseTime) };
}

/** Chaînes de requêtes critiques, mises à plat : chaque requête suit celle dont elle dépend. */
function chainsOf(report: SpeedReport): SpeedChainLink[] {
	const tree = itemsOf(report.audits?.['network-dependency-tree-insight'])
		.map((section) => section.value)
		.find((value): value is ReportItem => typeof value === 'object' && value !== null && (value as ReportItem).type === 'network-tree');
	const links: SpeedChainLink[] = [];
	const walk = (nodes: unknown, depth: number) => {
		if (typeof nodes !== 'object' || nodes === null || depth > MAX_CHAIN_DEPTH) return;
		const children = Object.values(nodes as Record<string, unknown>)
			.filter((node): node is ReportItem => typeof node === 'object' && node !== null)
			.sort((a, b) => numberOf(a.navStartToEndTime) - numberOf(b.navStartToEndTime));
		for (const node of children) {
			const url = urlOf(node.url);
			if (!url || links.length >= MAX_CHAIN_LINKS) continue;
			links.push({ url, depth, end: Math.round(numberOf(node.navStartToEndTime)), bytes: Math.round(numberOf(node.transferSize)) });
			walk(node.children, depth + 1);
		}
	};
	walk(tree?.chains, 0);
	return links;
}

/** Détail d'un passage, enregistré en base avec lui. */
export function extractSpeedDetail(report: SpeedReport): SpeedDetail {
	return {
		requests: requestsOf(report),
		weights: weightsOf(report),
		findings: findingsOf(report),
		lcp: lcpOf(report),
		milestones: milestonesOf(report),
		timings: timingsOf(report),
		chains: chainsOf(report)
	};
}

function imageOf(value: unknown): string | null {
	return typeof value === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(value) ? value : null;
}

/** Film du chargement : trop lourd pour la base, relu dans le rapport gardé à la demande. */
export function extractSpeedFilm(report: SpeedReport): SpeedFilm {
	const frames = itemsOf(report.audits?.['screenshot-thumbnails']).flatMap((item) => {
		const data = imageOf(item.data);
		return data ? [{ ms: Math.round(numberOf(item.timing)), data }] : [];
	});
	return { frames: frames.slice(0, MAX_FRAMES), final: imageOf(report.audits?.['final-screenshot']?.details?.data) };
}

/** `lighthouseResult` d'une réponse brute de PageSpeed Insights ; `null` si elle est illisible. */
export function speedReportOf(raw: string): SpeedReport | null {
	try {
		const body = JSON.parse(raw) as { lighthouseResult?: SpeedReport } | null;
		return body?.lighthouseResult ?? null;
	} catch {
		return null;
	}
}
