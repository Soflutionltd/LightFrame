/**
 * LIGHTFRAME - Statistiques de fréquentation : types partagés entre serveur et admin.
 */

export type AnalyticsPeriod = 'today' | 'yesterday' | '7d' | '30d' | '90d' | '12m' | 'custom';

/** Jours UTC au format AAAA-MM-JJ, bornes comprises. */
export type AnalyticsRange = { from: string; to: string };

export type AnalyticsGranularity = 'hour' | 'day' | 'month';

export type AnalyticsMetrics = {
	/** Visiteurs uniques de chaque jour, additionnés (sans cookie, un visiteur n'est pas reconnu d'un jour à l'autre). */
	visitors: number;
	/** Visites : suite de pages vues sans interruption de plus de 30 minutes. */
	sessions: number;
	pageviews: number;
	clicks: number;
	/** Demandes envoyées par les formulaires du site. */
	conversions: number;
	/** Clics sur un lien e-mail, téléphone, SMS ou WhatsApp. */
	contacts: number;
	/** Visites sans engagement : une seule page, moins de 10 secondes, ni demande ni contact. */
	bounces: number;
	/** Visites avec au moins une demande ou un contact. */
	converting: number;
	engagedMs: number;
};

/** Un point de courbe : une heure (AAAA-MM-JJTHH, UTC), un jour (AAAA-MM-JJ) ou un mois (AAAA-MM). */
export type AnalyticsPoint = AnalyticsMetrics & { label: string };

/** Dimensions décrites par la visite : chaque visite compte une fois. */
export const SESSION_DIMENSIONS = [
	'channel',
	'source',
	'referrer',
	'campaign',
	'medium',
	'term',
	'content',
	'network',
	'landing',
	'country',
	'region',
	'city',
	'device',
	'brand',
	'model',
	'browser',
	'browser_version',
	'os',
	'os_version',
	'screen',
	'language'
] as const;
export type SessionDimension = (typeof SESSION_DIMENSIONS)[number];

/** Dimensions décrites par l'événement : clics, formulaires, conversions. */
export const EVENT_DIMENSIONS = ['click', 'outbound', 'download', 'contact', 'form', 'block', 'goal'] as const;
export type EventDimension = (typeof EVENT_DIMENSIONS)[number];

export type AnalyticsDimension = SessionDimension | EventDimension | 'page';

/** Dimensions qui servent de filtre : toute dimension de visite, plus la page vue, un clic ou un bloc. */
export type AnalyticsFilterDimension = SessionDimension | 'page' | 'click' | 'block';
export type AnalyticsFilters = Partial<Record<AnalyticsFilterDimension, string>>;

export type SessionRow = {
	key: string;
	visitors: number;
	sessions: number;
	pageviews: number;
	bounces: number;
	engagedMs: number;
	converting: number;
	conversions: number;
};

export type PageRow = {
	key: string;
	visitors: number;
	pageviews: number;
	entries: number;
	exits: number;
	avgEngagedMs: number | null;
	avgScroll: number | null;
};

export type EventRow = { key: string; events: number; visitors: number; sessions: number };

export type DimensionRows =
	| { kind: 'session'; dimension: SessionDimension; rows: SessionRow[] }
	| { kind: 'page'; dimension: 'page'; rows: PageRow[] }
	| { kind: 'event'; dimension: EventDimension; rows: EventRow[] };

export type VitalName = 'lcp' | 'inp' | 'cls' | 'fcp' | 'ttfb';

/** Seuils « bon » et « mauvais » de Google pour chaque mesure (ms, sauf CLS). */
export const VITAL_THRESHOLDS: Record<VitalName, readonly [number, number]> = {
	lcp: [2500, 4000],
	inp: [200, 500],
	cls: [0.1, 0.25],
	fcp: [1800, 3000],
	ttfb: [800, 1800]
};

export type VitalSummary = {
	name: VitalName;
	/** 75e centile, la valeur que Google retient pour les Core Web Vitals. */
	p75: number | null;
	samples: number;
	good: number;
	needsImprovement: number;
	poor: number;
};

export type VitalPage = { path: string; samples: number; lcp: number | null; inp: number | null; cls: number | null };

/** Visites par jour de la semaine (0 = lundi) et heure locale du visiteur. */
export type HeatCell = { weekday: number; hour: number; sessions: number };

export type AnalyticsReport = {
	range: AnalyticsRange;
	previousRange: AnalyticsRange;
	granularity: AnalyticsGranularity;
	filters: AnalyticsFilters;
	totals: AnalyticsMetrics;
	previousTotals: AnalyticsMetrics;
	series: AnalyticsPoint[];
	previousSeries: AnalyticsPoint[];
	/** Une partie de la période est plus ancienne que le détail gardé (13 mois) : les filtres ne s'y appliquent pas. */
	partial: boolean;
	lists: Partial<Record<AnalyticsDimension, DimensionRows>>;
	heatmap: HeatCell[];
};

export type SiteVitals = { summary: VitalSummary[]; pages: VitalPage[] };

export type RealtimeReport = {
	/** Visiteurs actifs dans les 5 dernières minutes. */
	visitors: number;
	/** Pages vues par minute sur les 30 dernières minutes, de la plus ancienne à la plus récente. */
	perMinute: number[];
	pages: EventRow[];
	sources: EventRow[];
	countries: EventRow[];
};

/** Ce que le navigateur envoie à `/api/collect` (clés courtes : le corps part à chaque page). */
export type CollectPayload = {
	/** Site */
	s: string;
	/** Type : page vue, clic, envoi de formulaire, ou mesure d'engagement d'une page vue */
	t: 'pageview' | 'click' | 'form' | 'engage';
	/** Adresse complète de la page (les paramètres UTM et identifiants de clic en sont extraits). */
	u: string;
	/** Identifiant aléatoire de la page vue, gardé en mémoire le temps de la page seulement. */
	i?: string;
	/** Référent : `document.referrer` au chargement, la page précédente ensuite. */
	r?: string;
	/** Page */
	p?: string;
	/** Bloc cliqué */
	b?: string;
	/** Composant du bloc cliqué */
	c?: string;
	/** Libellé du bouton, du lien ou du formulaire */
	l?: string;
	/** Cible du lien */
	h?: string;
	/** Largeur et hauteur de l'écran, en points CSS */
	sw?: number;
	sh?: number;
	/** Langue du navigateur */
	lg?: string;
	/** Modèle et version du système, donnés par les navigateurs Chromium */
	md?: string;
	pv?: string;
	/** Temps passé sur la page, onglet visible (ms) */
	e?: number;
	/** Défilement maximal (%) */
	d?: number;
	/** Core Web Vitals de la page */
	v?: Partial<Record<VitalName, number>>;
};
