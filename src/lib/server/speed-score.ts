/**
 * LIGHTFRAME - Vitesse : notes sur 100 calculées par LightFrame, sans service tiers.
 *
 * Performance : le 75e centile des mesures des vrais visiteurs, noté avec les courbes
 * log-normales et les pondérations publiées par Lighthouse. Accessibilité, Bonnes pratiques et
 * SEO : moyenne pondérée des contrôles maison, avec les poids des audits Lighthouse du même nom.
 *
 * Courbes, poids et formule relevés dans Lighthouse 13.7.0 (GoogleChrome/lighthouse :
 * `core/config/default-config.js`, `core/audits/metrics/*.js`, `shared/statistics.js`,
 * `shared/util.js`, `core/scoring.js`).
 *
 * `erf` et `logNormalScore` reprennent `shared/statistics.js` de Lighthouse :
 * Copyright 2017 Google LLC, sous licence Apache 2.0 (http://www.apache.org/licenses/LICENSE-2.0).
 * Modifications : portage en TypeScript.
 */
import type {
	SpeedCheck,
	SpeedCheckId,
	SpeedFieldMetric,
	SpeedFieldScore,
	SpeedHtmlCategory,
	SpeedHtmlScore,
	SpeedScan,
	SpeedScanView,
	SpeedStrategy
} from '#lib/types/speed.js';

/** Bornes exactes des tranches de note de Lighthouse (`shared/statistics.js`). */
const MIN_PASSING_SCORE = 0.9000000000000000222;
const MAX_AVERAGE_SCORE = 0.8999999999999999112;
const MIN_AVERAGE_SCORE = 0.5;
const MAX_FAILING_SCORE = 0.4999999999999999445;
const INVERSE_ERFC_ONE_FIFTH = 0.9061938024368232;

/** Fonction d'erreur de Gauss, approximation d'Abramowitz et Stegun (formule 7.1.26). */
function erf(input: number): number {
	const sign = Math.sign(input);
	const x = Math.abs(input);
	const t = 1 / (1 + 0.3275911 * x);
	const y = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
	return sign * (1 - y * Math.exp(-x * x));
}

export type LogNormalCurve = { p10: number; median: number };

/** Note entre 0 et 1 d'une valeur sur une courbe log-normale : 0,9 au point `p10`, 0,5 à la médiane. */
export function logNormalScore({ median, p10 }: LogNormalCurve, value: number): number {
	if (value <= 0) return 1;
	const standardizedX = (Math.log(Math.max(Number.MIN_VALUE, value / median)) * INVERSE_ERFC_ONE_FIFTH) / -Math.log(Math.max(Number.MIN_VALUE, p10 / median));
	const percentile = (1 - erf(standardizedX)) / 2;
	if (value <= p10) return Math.max(MIN_PASSING_SCORE, Math.min(1, percentile));
	if (value <= median) return Math.max(MIN_AVERAGE_SCORE, Math.min(MAX_AVERAGE_SCORE, percentile));
	return Math.max(0, Math.min(MAX_FAILING_SCORE, percentile));
}

/**
 * Note d'une mesure comme l'affiche Lighthouse (`shared/util.js`) : léger relèvement au-dessus de
 * 0,9, puis arrondi à deux décimales par défaut.
 */
export function metricScore(curve: LogNormalCurve, value: number): number {
	let percentile = logNormalScore(curve, value);
	if (percentile > 0.9) percentile += 0.05 * (percentile - 0.9);
	return Math.floor(percentile * 100) / 100;
}

/**
 * Courbes de Lighthouse par appareil. L'INP n'a qu'une courbe (`interaction-to-next-paint.js`) ;
 * il remplace le TBT du labo, qui mesure lui aussi la réactivité de la page.
 */
export const FIELD_CURVES: Record<SpeedStrategy, Record<SpeedFieldMetric, LogNormalCurve>> = {
	mobile: {
		fcp: { p10: 1800, median: 3000 },
		lcp: { p10: 2500, median: 4000 },
		cls: { p10: 0.1, median: 0.25 },
		inp: { p10: 200, median: 500 }
	},
	desktop: {
		fcp: { p10: 934, median: 1600 },
		lcp: { p10: 1200, median: 2400 },
		cls: { p10: 0.1, median: 0.25 },
		inp: { p10: 200, median: 500 }
	}
};

/**
 * Poids de la note Performance de Lighthouse : FCP 10, LCP 25, TBT 30 (ici l'INP), CLS 25. Le Speed
 * Index (10) n'a pas d'équivalent chez les visiteurs : son poids est retiré, la note porte sur 90.
 */
export const FIELD_WEIGHTS: Record<SpeedFieldMetric, number> = { fcp: 10, lcp: 25, cls: 25, inp: 30 };

/** Visites ayant remonté un LCP sous lesquelles la note n'est pas calculée : trop peu pour un 75e centile fiable. */
export const MIN_FIELD_SAMPLES = 20;

/** Moyenne pondérée arrondie comme Lighthouse (`core/scoring.js`), sur 100. */
function weightedScore(items: Array<{ score: number; weight: number }>): number | null {
	const weighted = items.filter((item) => item.weight > 0);
	const weight = weighted.reduce((sum, item) => sum + item.weight, 0);
	if (weight === 0) return null;
	const mean = Math.round((weighted.reduce((sum, item) => sum + item.score * item.weight, 0) / weight) * 100) / 100;
	return Math.round(mean * 100);
}

/** 75e centile de chaque mesure des visiteurs d'un appareil ; `null` quand aucune visite ne l'a remontée. */
export type FieldPercentiles = Partial<Record<SpeedFieldMetric | 'ttfb', number>>;

/**
 * Note Performance d'un appareil à partir du 75e centile de ses mesures. Une mesure absente (aucun
 * clic pour l'INP, navigateur sans CLS) voit son poids retiré ; sans LCP, aucune note.
 */
export function fieldScore(strategy: SpeedStrategy, percentiles: FieldPercentiles, samples: number): SpeedFieldScore {
	const metrics: SpeedFieldScore['metrics'] = {};
	const missing: SpeedFieldMetric[] = [];
	const items: Array<{ score: number; weight: number }> = [];
	for (const metric of Object.keys(FIELD_WEIGHTS) as SpeedFieldMetric[]) {
		const p75 = percentiles[metric];
		if (p75 === undefined) {
			missing.push(metric);
			continue;
		}
		const score = metricScore(FIELD_CURVES[strategy][metric], p75);
		metrics[metric] = { p75, score: Math.round(score * 100) };
		items.push({ score, weight: FIELD_WEIGHTS[metric] });
	}
	const enough = samples >= MIN_FIELD_SAMPLES && percentiles.lcp !== undefined;
	return {
		score: enough ? weightedScore(items) : null,
		samples,
		required: MIN_FIELD_SAMPLES,
		metrics,
		ttfb: percentiles.ttfb ?? null,
		missing
	};
}

/**
 * Poids des audits de Lighthouse repris par les contrôles maison, par catégorie. Un même contrôle
 * peut compter dans deux catégories, comme `image-alt` et `document-title` chez Lighthouse.
 */
export const CHECK_WEIGHTS: Record<SpeedHtmlCategory, Partial<Record<SpeedCheckId, number>>> = {
	accessibility: {
		accesskeys: 7,
		'aria-hidden-body': 10,
		'aria-roles': 10,
		'button-name': 10,
		bypass: 7,
		'definition-list': 7,
		dlitem: 7,
		'document-title': 7,
		'duplicate-id-aria': 10,
		'frame-title': 7,
		'heading-order': 3,
		'html-has-lang': 7,
		'html-lang-valid': 7,
		'html-xml-lang-mismatch': 3,
		'image-alt': 10,
		'input-button-name': 10,
		'input-image-alt': 10,
		label: 10,
		'landmark-one-main': 3,
		'link-name': 7,
		list: 7,
		listitem: 7,
		'meta-refresh': 10,
		'meta-viewport': 10,
		'object-alt': 7,
		'select-name': 10,
		'skip-link': 3,
		tabindex: 7,
		'valid-lang': 7,
		'video-caption': 10
	},
	'best-practices': {
		'is-on-https': 5,
		'redirects-http': 1,
		doctype: 1,
		charset: 1,
		'paste-preventing-inputs': 3
	},
	seo: {
		// Lighthouse le pèse à 31 % au moins de la catégorie : une page non indexable échoue en SEO.
		'is-crawlable': 93 / 23,
		'document-title': 1,
		'meta-description': 1,
		'http-status-code': 1,
		'link-text': 1,
		'crawlable-anchors': 1,
		'robots-txt': 1,
		'image-alt': 1,
		hreflang: 1,
		canonical: 1
	}
};

/** Audits notés (poids non nul) de chaque catégorie dans Lighthouse 13.7.0. */
export const LIGHTHOUSE_AUDITS: Record<SpeedHtmlCategory, number> = { accessibility: 58, 'best-practices': 13, seo: 10 };

/** Note de chaque catégorie à partir des contrôles applicables de la page. */
export function htmlScores(checks: SpeedCheck[]): Record<SpeedHtmlCategory, SpeedHtmlScore> {
	const scoreOf = (category: SpeedHtmlCategory): SpeedHtmlScore => {
		const weights = CHECK_WEIGHTS[category];
		const applied = checks.filter((check) => weights[check.id] !== undefined);
		return {
			score: weightedScore(applied.map((check) => ({ score: check.passed ? 1 : 0, weight: weights[check.id] ?? 0 }))),
			checked: applied.length,
			lighthouseAudits: LIGHTHOUSE_AUDITS[category],
			failed: applied.filter((check) => !check.passed).map((check) => check.id)
		};
	};
	return { accessibility: scoreOf('accessibility'), 'best-practices': scoreOf('best-practices'), seo: scoreOf('seo') };
}

/** Diagnostic enregistré, avec ses notes calculées ; sans contrôles (analyse ancienne), pas de note. */
export function scanView(scan: SpeedScan): SpeedScanView {
	return { ...scan, scores: scan.checks ? htmlScores(scan.checks) : null };
}
