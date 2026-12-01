/**
 * LIGHTFRAME - Vitesse : comparaison de deux mesures (deux sites, ou la même page avant et après).
 *
 * Calcul pur, du point de vue de B face à A. Une mesure de laboratoire varie d'un passage à
 * l'autre : un écart plus petit que cette variation est dit « équivalent », jamais présenté
 * comme un gain ou une perte.
 */
import {
	SPEED_CATEGORIES,
	SPEED_RESOURCE_TYPES,
	type SpeedAudit,
	type SpeedCategory,
	type SpeedCompareLine,
	type SpeedCompareWarning,
	type SpeedComparison,
	type SpeedDelta,
	type SpeedMetricId,
	type SpeedVerdict
} from '#lib/types/speed.js';

/** Écart de note toujours tenu pour du bruit, même quand les passages d'une analyse sont identiques. */
const SCORE_NOISE = 3;
/** Écart relatif d'une durée ou d'un poids sous lequel deux mesures sont équivalentes. */
const RELATIVE_NOISE = 0.1;
/** Planchers : sous ces écarts absolus, une différence relative n'a pas de sens. */
const MS_FLOOR = 50;
const CLS_FLOOR = 0.01;
const BYTES_FLOOR = 10_240;

const METRIC_IDS: readonly SpeedMetricId[] = ['fcp', 'lcp', 'tbt', 'cls', 'si'];

function verdictOf(delta: number, higherIsBetter: boolean, noise: number): SpeedVerdict {
	if (Math.abs(delta) <= noise) return 'equal';
	return delta > 0 === higherIsBetter ? 'better' : 'worse';
}

function deltaOf(a: number | null, b: number | null, higherIsBetter: boolean, noise: (a: number, b: number) => number): SpeedDelta {
	if (a === null || b === null) return { a, b, delta: null, verdict: 'unknown' };
	const delta = b - a;
	return { a, b, delta, verdict: verdictOf(delta, higherIsBetter, noise(a, b)) };
}

/** Étendue des notes de performance entre les passages d'une analyse : sa variation observée. */
function spreadOf(audit: SpeedAudit): number {
	return audit.range ? audit.range.high - audit.range.low : 0;
}

const relative = (floor: number) => (a: number, b: number) => Math.max(floor, Math.max(a, b) * RELATIVE_NOISE);

function weightOf(audit: SpeedAudit, type: string): number | null {
	return audit.detail?.weights.find((weight) => weight.type === type)?.bytes ?? null;
}

function requestsOf(audit: SpeedAudit): number | null {
	return audit.detail?.weights.find((weight) => weight.type === 'total')?.requests ?? null;
}

/** Compare B à A. Les deux mesures doivent porter sur le même appareil. */
export function compareSpeed(a: SpeedAudit, b: SpeedAudit): SpeedComparison {
	const scoreNoise = Math.max(SCORE_NOISE, spreadOf(a), spreadOf(b));
	const scores = Object.fromEntries(
		SPEED_CATEGORIES.map((category) => [category, deltaOf(a.scores[category], b.scores[category], true, () => (category === 'performance' ? scoreNoise : SCORE_NOISE))])
	) as Record<SpeedCategory, SpeedDelta>;

	const metrics = Object.fromEntries(
		METRIC_IDS.map((id) => [id, deltaOf(a.metrics[id]?.value ?? null, b.metrics[id]?.value ?? null, false, relative(id === 'cls' ? CLS_FLOOR : MS_FLOOR))])
	) as Record<SpeedMetricId, SpeedDelta>;

	const bytes = deltaOf(weightOf(a, 'total'), weightOf(b, 'total'), false, relative(BYTES_FLOOR));
	const requests = deltaOf(requestsOf(a), requestsOf(b), false, relative(1));
	const thirdPartyBytes = deltaOf(weightOf(a, 'third-party'), weightOf(b, 'third-party'), false, relative(BYTES_FLOOR));
	const weights = SPEED_RESOURCE_TYPES.map((type) => ({ type, ...deltaOf(weightOf(a, type), weightOf(b, type), false, relative(BYTES_FLOOR)) })).filter(
		(weight) => (weight.a ?? 0) > 0 || (weight.b ?? 0) > 0
	);

	const lines: SpeedCompareLine[] = [];
	const performance = scores.performance;
	if (performance.delta !== null) lines.push({ code: 'score', verdict: performance.verdict, points: Math.abs(performance.delta) });
	if (metrics.lcp.delta !== null) lines.push({ code: 'lcp', verdict: metrics.lcp.verdict, ms: Math.abs(Math.round(metrics.lcp.delta)) });
	if (bytes.delta !== null) lines.push({ code: 'weight', verdict: bytes.verdict, bytes: Math.abs(bytes.delta) });

	const warnings: SpeedCompareWarning[] = [];
	if (a.lighthouseVersion !== b.lighthouseVersion) warnings.push('lighthouse-version');
	if (a.runs !== b.runs) warnings.push('runs');
	if (!a.detail || !b.detail) warnings.push('no-detail');

	return { scores, metrics, bytes, requests, thirdPartyBytes, weights, lines, warnings };
}
