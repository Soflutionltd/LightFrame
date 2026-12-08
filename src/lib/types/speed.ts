/**
 * LIGHTFRAME - Vitesse : analyses PageSpeed Insights (labo Google), partagées entre serveur et admin.
 */
import type { PageSeoScan } from '#lib/types/seo-audit.js';
import { pathOf } from '#lib/utils/responsive-image.js';

export type SpeedStrategy = 'mobile' | 'desktop';

export const SPEED_STRATEGIES: readonly SpeedStrategy[] = ['mobile', 'desktop'];

export type SpeedCategory = 'performance' | 'accessibility' | 'best-practices' | 'seo';

export const SPEED_CATEGORIES: readonly SpeedCategory[] = ['performance', 'accessibility', 'best-practices', 'seo'];

export type SpeedMetricId = 'fcp' | 'lcp' | 'tbt' | 'cls' | 'si';

export type SpeedMetric = {
	/** Valeur brute de Lighthouse (ms, sauf CLS). */
	value: number | null;
	/** Valeur formatée par Google dans la langue demandée (« 3,3 s »). */
	display: string | null;
	/** Note de la mesure entre 0 et 1. */
	score: number | null;
};

export type SpeedAdvice = {
	id: string;
	category: SpeedCategory;
	title: string;
	description: string;
	/** Gain annoncé par Google (« Économies estimées : 540 ms »). */
	display: string | null;
	savingsMs: number;
	savingsBytes: number;
	/** Mesures que ce conseil améliorerait (« FCP », « LCP », « TBT », « CLS », « INP ») ; absent des analyses anciennes. */
	metrics?: SpeedSavedMetric[];
};

export const SPEED_SAVED_METRICS = ['FCP', 'LCP', 'TBT', 'CLS', 'INP'] as const;

export type SpeedSavedMetric = (typeof SPEED_SAVED_METRICS)[number];

export type SpeedAudit = {
	id: string;
	path: string;
	strategy: SpeedStrategy;
	/** Notes sur 100, `null` quand Google n'a pas pu noter la catégorie. */
	scores: Record<SpeedCategory, number | null>;
	metrics: Partial<Record<SpeedMetricId, SpeedMetric>>;
	advice: SpeedAdvice[];
	lighthouseVersion: string | null;
	createdAt: string;
	/** Passages réellement mesurés, et nombre visé : les notes sont celles du passage médian. */
	runs: number;
	runsTarget: number;
	/** Notes de performance la plus basse et la plus haute des passages ; `null` avec un seul passage. */
	range: { low: number; high: number } | null;
	/** Nom donné à l'instantané épinglé ; `null` si l'analyse n'est pas épinglée. */
	pinnedLabel: string | null;
	/** Détail du passage médian ; `null` pour une analyse faite avant qu'il soit enregistré. */
	detail: SpeedDetail | null;
	/** Le rapport brut du passage médian est gardé : le film du chargement peut être relu. */
	hasReport: boolean;
};

export type SpeedResourceType = 'document' | 'stylesheet' | 'script' | 'image' | 'font' | 'media' | 'other';

export const SPEED_RESOURCE_TYPES: readonly SpeedResourceType[] = ['document', 'stylesheet', 'script', 'image', 'font', 'media', 'other'];

/** Une requête du chargement : début et fin en millisecondes depuis le départ de la navigation. */
export type SpeedRequest = {
	url: string;
	type: SpeedResourceType;
	start: number;
	end: number;
	/** Octets transférés sur le réseau (compressés). */
	bytes: number;
	status: number;
	thirdParty: boolean;
};

export type SpeedWeight = {
	type: SpeedResourceType | 'total' | 'third-party';
	requests: number;
	bytes: number;
};

/** Ressource mise en cause par un défaut : un fichier (`url`) ou un service tiers (`label` seul). */
export type SpeedFindingResource = {
	url: string | null;
	/** Texte alternatif de l'image ou nom du service tiers. */
	label: string | null;
	bytes: number;
	savedBytes: number;
	savedMs: number;
};

/** Un défaut relevé par Lighthouse, rattaché aux ressources du site qui le causent. */
export type SpeedFinding = {
	id: string;
	title: string;
	resources: SpeedFindingResource[];
	metrics?: SpeedSavedMetric[];
};

/** Jalons du chargement, en millisecondes depuis le départ de la navigation. */
export const SPEED_MILESTONES = ['ttfb', 'fcp', 'lcp', 'tti', 'load'] as const;

export type SpeedMilestone = { id: (typeof SPEED_MILESTONES)[number]; ms: number };

/** Une requête d'une chaîne critique : `depth` dit à quel point elle dépend des précédentes. */
export type SpeedChainLink = { url: string; depth: number; end: number; bytes: number };

/** Le plus grand élément affiché (LCP) et les étapes qui l'ont retardé. */
export type SpeedLcp = {
	element: string | null;
	phases: Array<{ id: string; label: string; ms: number }>;
};

export type SpeedDetail = {
	requests: SpeedRequest[];
	weights: SpeedWeight[];
	findings: SpeedFinding[];
	lcp: SpeedLcp | null;
	/** Absents des analyses enregistrées avant qu'ils soient relevés. */
	milestones?: SpeedMilestone[];
	/** Temps passé en redirections et à attendre la réponse du serveur, en millisecondes. */
	timings?: { redirectMs: number; serverMs: number };
	chains?: SpeedChainLink[];
};

/** Film du chargement : vignettes prises par Lighthouse, en adresses `data:`. */
export type SpeedFilm = {
	frames: Array<{ ms: number; data: string }>;
	final: string | null;
};

/** Règles du diagnostic maison : enregistrées par leur code, mises en phrase à l'affichage. */
export const SPEED_RULES = [
	'image-unsized',
	'image-eager',
	'image-no-srcset',
	'image-legacy-format',
	'script-blocking',
	'script-third-party',
	'style-blocking',
	'font-preload-crossorigin'
] as const;

export type SpeedRuleId = (typeof SPEED_RULES)[number];

export type SpeedIssueResource = { url: string; label: string | null };

export type SpeedIssue = { rule: SpeedRuleId; resources: SpeedIssueResource[] };

/**
 * Contrôles maison des catégories Accessibilité, Bonnes pratiques et SEO : chacun reprend un audit
 * de Lighthouse du même nom, vérifiable dans le HTML et les en-têtes de la page, sans navigateur.
 */
export const SPEED_CHECKS = [
	'accesskeys',
	'aria-hidden-body',
	'aria-roles',
	'button-name',
	'bypass',
	'definition-list',
	'dlitem',
	'document-title',
	'duplicate-id-aria',
	'frame-title',
	'heading-order',
	'html-has-lang',
	'html-lang-valid',
	'html-xml-lang-mismatch',
	'image-alt',
	'input-button-name',
	'input-image-alt',
	'label',
	'landmark-one-main',
	'link-name',
	'list',
	'listitem',
	'meta-refresh',
	'meta-viewport',
	'object-alt',
	'select-name',
	'skip-link',
	'tabindex',
	'valid-lang',
	'video-caption',
	'is-on-https',
	'redirects-http',
	'doctype',
	'charset',
	'paste-preventing-inputs',
	'is-crawlable',
	'meta-description',
	'http-status-code',
	'link-text',
	'crawlable-anchors',
	'robots-txt',
	'hreflang',
	'canonical'
] as const;

export type SpeedCheckId = (typeof SPEED_CHECKS)[number];

/** Résultat d'un contrôle applicable à la page ; un contrôle sans objet n'est pas enregistré. */
export type SpeedCheck = { id: SpeedCheckId; passed: boolean; resources: SpeedIssueResource[] };

/** Catégories notées à partir du HTML de la page. */
export const SPEED_HTML_CATEGORIES = ['accessibility', 'best-practices', 'seo'] as const;

export type SpeedHtmlCategory = (typeof SPEED_HTML_CATEGORIES)[number];

/** Note maison d'une catégorie et ce qu'elle couvre de Lighthouse. */
export type SpeedHtmlScore = {
	/** Note sur 100 ; `null` si aucun contrôle de la catégorie ne s'applique. */
	score: number | null;
	/** Contrôles de LightFrame appliqués à la page, et audits notés de Lighthouse dans la catégorie. */
	checked: number;
	lighthouseAudits: number;
	failed: SpeedCheckId[];
};

/** Diagnostic maison d'une page : lu dans son HTML rendu, sans navigateur ni service tiers. */
export type SpeedScan = {
	path: string;
	scannedAt: string;
	/** Poids du HTML non compressé. */
	htmlBytes: number;
	images: number;
	scripts: number;
	stylesheets: number;
	issues: SpeedIssue[];
	/** Contrôles Accessibilité, Bonnes pratiques et SEO ; `null` pour un diagnostic fait avant eux. */
	checks: SpeedCheck[] | null;
	/** Ce que l'audit SEO du site garde de la page ; `null` pour un diagnostic fait avant lui. */
	seo: PageSeoScan | null;
};

/** Diagnostic d'une page tel que l'écran le reçoit : avec ses notes maison calculées. */
export type SpeedScanView = SpeedScan & { scores: Record<SpeedHtmlCategory, SpeedHtmlScore> | null };

/** Mesures des vrais visiteurs reprises dans la note Performance maison. */
export const SPEED_FIELD_METRICS = ['fcp', 'lcp', 'cls', 'inp'] as const;

export type SpeedFieldMetric = (typeof SPEED_FIELD_METRICS)[number];

/**
 * Note Performance calculée par LightFrame à partir des vrais visiteurs d'un appareil : 75e centile
 * de chaque mesure sur la période, noté avec les courbes publiques de Lighthouse.
 */
export type SpeedFieldScore = {
	/** Note sur 100 ; `null` tant que les visites mesurées sont trop peu nombreuses. */
	score: number | null;
	/** Visites qui ont remonté un LCP, et le minimum demandé pour noter. */
	samples: number;
	required: number;
	/** 75e centile et note sur 100 de chaque mesure disponible. */
	metrics: Partial<Record<SpeedFieldMetric, { p75: number; score: number }>>;
	/** Temps de réponse du serveur (75e centile), affiché sans compter dans la note, comme dans Lighthouse. */
	ttfb: number | null;
	/** Mesures qui manquent et dont le poids est retiré du calcul. */
	missing: SpeedFieldMetric[];
};

/** Notes Performance des vrais visiteurs, par appareil, pour le site entier ou une page. */
export type SpeedFieldScores = Record<SpeedStrategy, SpeedFieldScore>;

/** Une page du site dans la vue d'ensemble : diagnostic maison et dernière mesure de Google. */
export type SpeedSitePage = {
	path: string;
	label: string;
	/** Page du site, ou fiche d'une extension (œuvre de la galerie). */
	kind: 'page' | 'artwork';
	scan: SpeedScanView | null;
	/** Note Performance des vrais visiteurs de la page, par appareil. */
	field: SpeedFieldScores;
	/** Nombre de ressources en défaut au diagnostic maison ; `null` si la page n'a pas été analysée. */
	issues: number | null;
	/** Dernière mesure de Google par appareil ; vide si la page n'a jamais été mesurée. */
	measures: Partial<Record<SpeedStrategy, SpeedPageMeasure>>;
};

/** Résumé de la dernière mesure d'une page par Google, pour un appareil. */
export type SpeedPageMeasure = {
	scores: Record<SpeedCategory, number | null>;
	/** Mesures du labo telles que Google les formate (« 2,7 s »). */
	metrics: Partial<Record<SpeedMetricId, string>>;
	/** Poids transféré du passage médian ; `null` si son détail n'est pas enregistré. */
	bytes: number | null;
	measuredAt: string;
};

/** Visites d'un navigateur sur la période, et celles qui ont fourni chaque mesure réelle. */
export type SpeedVitalsCoverage = { browser: string; pageviews: number; lcp: number; inp: number; cls: number };

/** Fichier de la médiathèque reconnu derrière une ressource du rapport, par chemin sans extension. */
export type SpeedMediaIndex = Record<string, { name: string }>;

/**
 * Chemin d'un fichier sans son extension ni son suffixe de taille réduite : l'original et toutes
 * ses tailles réduites (`uuid.webp`, `uuid.w800.<marque>.avif`) partagent le même.
 */
export function mediaStemOf(url: string): string | null {
	const match = /^(\/r2\/[\w/-]+)\.[\w.]+$/.exec(pathOf(url));
	return match ? match[1] : null;
}

/** Rapports bruts de Google dans le bucket, hors du dossier des médias : la route /r2 ne les sert pas. */
export const SPEED_REPORT_PREFIX = 'speed-reports/';

/** Passages d'une analyse lancée à la main : la médiane de trois écarte une mesure isolée. */
export const SPEED_RUNS = 3;

/** Une mesure externe est enregistrée sous son adresse complète, une page du site sous son chemin. */
export function isExternalSpeedPath(path: string): boolean {
	return /^https?:\/\//.test(path);
}

export type SpeedHistoryPoint = {
	strategy: SpeedStrategy;
	performance: number | null;
	/** Poids transféré du passage médian ; `null` pour une analyse sans détail. */
	bytes: number | null;
	createdAt: string;
};

/** Sens d'un écart, du point de vue de B face à A. `equal` : dans la marge de variation d'une mesure. */
export type SpeedVerdict = 'better' | 'worse' | 'equal' | 'unknown';

/** Une ligne de la comparaison : la valeur chez A, chez B, et ce que l'écart veut dire pour B. */
export type SpeedDelta = { a: number | null; b: number | null; delta: number | null; verdict: SpeedVerdict };

export type SpeedCompareWarning = 'lighthouse-version' | 'runs' | 'no-detail';

/** Phrase de résumé, enregistrée par son code et mise en mots à l'affichage. */
export type SpeedCompareLine =
	| { code: 'score'; verdict: SpeedVerdict; points: number }
	| { code: 'lcp'; verdict: SpeedVerdict; ms: number }
	| { code: 'weight'; verdict: SpeedVerdict; bytes: number };

export type SpeedComparison = {
	scores: Record<SpeedCategory, SpeedDelta>;
	metrics: Record<SpeedMetricId, SpeedDelta>;
	/** Poids transféré et nombre de requêtes ; `unknown` si l'une des deux mesures n'a pas de détail. */
	bytes: SpeedDelta;
	requests: SpeedDelta;
	thirdPartyBytes: SpeedDelta;
	weights: Array<{ type: SpeedResourceType } & SpeedDelta>;
	lines: SpeedCompareLine[];
	warnings: SpeedCompareWarning[];
};

/** Ce qu'on peut placer d'un côté d'une comparaison : la dernière mesure d'une adresse, ou un instantané épinglé. */
export type SpeedCompareOption = { key: string; label: string; kind: 'page' | 'external' | 'snapshot' };

/** Comparaisons partagées dans le bucket, hors du dossier des médias : la route /r2 ne les sert pas. */
export const SPEED_SHARE_PREFIX = 'speed-shares/';
/** Durée de vie d'un lien : assez pour un échange avec un client, pas assez pour être oublié ouvert. */
export const SPEED_SHARE_DAYS = 30;

/** Une image du film prête à l'affichage ; `final` : la capture de fin, sans heure dans le rapport. */
export type SpeedClip = { ms: number; data: string; final: boolean };

export function speedClips(film: SpeedFilm): SpeedClip[] {
	const frames = film.frames.map((frame) => ({ ms: frame.ms, data: frame.data, final: false }));
	return film.final ? [...frames, { ms: frames.at(-1)?.ms ?? 0, data: film.final, final: true }] : frames;
}

/** Ce qu'on montre d'une mesure dans une comparaison : rien qui ne soit déjà public sur la page mesurée. */
export type SpeedShareSide = {
	label: string;
	measuredAt: string;
	lighthouseVersion: string | null;
	runs: number;
	scores: Record<SpeedCategory, number | null>;
};

export type SpeedShareDevice = {
	a: SpeedShareSide;
	b: SpeedShareSide;
	comparison: SpeedComparison;
	films: { a: SpeedClip[]; b: SpeedClip[] } | null;
};

/** Copie figée d'une comparaison, telle que la page publique la lit. */
export type SpeedSharePayload = {
	createdAt: string;
	devices: Partial<Record<SpeedStrategy, SpeedShareDevice>>;
};

/** Un lien partagé encore valable, vu de l'administration : le jeton n'y figure jamais. */
export type SpeedShareSummary = { id: string; aLabel: string; bLabel: string; createdAt: string; expiresAt: string };
