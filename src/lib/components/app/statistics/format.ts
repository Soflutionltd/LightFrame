/**
 * LIGHTFRAME - Statistiques : libellés, formats et export CSV de l'administration.
 */
import type {
	AnalyticsDimension,
	AnalyticsFilterDimension,
	AnalyticsMetrics,
	DimensionRows,
	VitalName
} from '#lib/types/analytics.js';
import { m } from '#lib/paraglide/messages.js';
import { getLocale, type Locale } from '#lib/i18n.js';

/**
 * Un formateur par langue, recréé seulement quand la langue change : le module est partagé
 * entre les requêtes côté serveur, une instance figée au chargement garderait la première langue.
 */
function perLocale<T>(make: (locale: Locale) => T): () => T {
	let cachedLocale: Locale | null = null;
	let cached: T | undefined;
	return () => {
		const locale = getLocale();
		if (cached === undefined || locale !== cachedLocale) {
			cached = make(locale);
			cachedLocale = locale;
		}
		return cached;
	};
}

const numberFormat = perLocale((locale) => new Intl.NumberFormat(locale));
const decimalFormat = perLocale((locale) => new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
const percentFormat = perLocale((locale) => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }));
const clsFormat = perLocale((locale) => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }));
const regionNames = perLocale((locale) => new Intl.DisplayNames([locale], { type: 'region' }));
const languageNames = perLocale((locale) => new Intl.DisplayNames([locale], { type: 'language' }));

export const formatNumber = (value: number): string => numberFormat().format(value);
export const formatDecimal = (value: number): string => decimalFormat().format(value);
export const formatPercent = (ratio: number): string => percentFormat().format(ratio);

export function formatDuration(ms: number): string {
	const seconds = Math.round(ms / 1000);
	if (seconds < 60) return `${seconds} s`;
	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) return `${minutes} min ${String(seconds % 60).padStart(2, '0')} s`;
	return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`;
}

export function countryName(code: string): string {
	try {
		return regionNames().of(code) ?? code;
	} catch {
		return code;
	}
}

export function flag(code: string): string {
	if (!/^[A-Z]{2}$/.test(code)) return '';
	return String.fromCodePoint(...[...code].map((char) => 0x1f1e6 + char.charCodeAt(0) - 65));
}

function languageName(tag: string): string {
	try {
		const name = languageNames().of(tag) ?? tag;
		return name.charAt(0).toUpperCase() + name.slice(1);
	} catch {
		return tag;
	}
}

type Label = () => string;
const brand = (name: string): Label => () => name;

const CHANNEL_LABELS: Record<string, Label> = {
	direct: m.stats_channel_direct,
	organic_search: m.stats_channel_organic_search,
	paid_search: m.stats_channel_paid_search,
	organic_social: m.stats_channel_organic_social,
	paid_social: m.stats_channel_paid_social,
	email: m.stats_channel_email,
	ai: m.stats_channel_ai,
	display: m.stats_channel_display,
	referral: m.stats_channel_referral,
	other: m.stats_channel_other
};

const NETWORK_LABELS: Record<string, Label> = {
	google_ads: brand('Google Ads'),
	meta: m.stats_network_meta,
	microsoft_ads: brand('Microsoft Ads'),
	tiktok: brand('TikTok'),
	linkedin: brand('LinkedIn'),
	x: brand('X'),
	pinterest: brand('Pinterest'),
	snapchat: brand('Snapchat')
};

const DEVICE_LABELS: Record<string, Label> = {
	mobile: m.stats_device_mobile,
	tablet: m.stats_device_tablet,
	desktop: m.stats_device_desktop
};

const LINK_KIND_LABELS: Record<string, Label> = {
	internal: m.stats_link_internal,
	outbound: m.stats_link_outbound,
	download: m.stats_link_download,
	email: m.stats_channel_email,
	phone: m.stats_link_phone,
	sms: brand('SMS'),
	whatsapp: brand('WhatsApp')
};

const GOAL_LABELS: Record<string, Label> = { inquiry: m.stats_goal_inquiry };

const SUBJECT_LABELS: Record<string, Label> = {
	artwork: m.stats_goal_artwork,
	artist: m.stats_goal_artist,
	exhibition: m.stats_goal_exhibition,
	contact: m.stats_goal_contact
};

export const DIMENSION_TITLES: Record<AnalyticsDimension, Label> = {
	page: m.stats_dim_page,
	landing: m.stats_dim_landing,
	channel: m.stats_dim_channel,
	source: m.stats_dim_source,
	referrer: m.stats_dim_referrer,
	campaign: m.stats_dim_campaign,
	medium: m.stats_dim_medium,
	term: m.stats_dim_term,
	content: m.stats_dim_content,
	network: m.stats_dim_network,
	country: m.stats_dim_country,
	region: m.stats_dim_region,
	city: m.stats_dim_city,
	language: m.stats_dim_language,
	device: m.stats_dim_device,
	brand: m.stats_dim_brand,
	model: m.stats_dim_model,
	browser: m.stats_dim_browser,
	browser_version: m.stats_dim_browser_version,
	os: m.stats_dim_os,
	os_version: m.stats_dim_os_version,
	screen: m.stats_dim_screen,
	click: m.stats_dim_click,
	contact: m.stats_dim_contact,
	outbound: m.stats_dim_outbound,
	download: m.stats_dim_download,
	form: m.stats_dim_form,
	block: m.stats_dim_block,
	goal: m.stats_dim_goal
};

/** Coupe une clé composée « a|b|c » en partant de la droite : seul le premier morceau peut contenir « | ». */
function splitRight(key: string, parts: number): string[] {
	const pieces = key.split('|');
	if (pieces.length <= parts) return [...Array.from({ length: parts - pieces.length }, () => ''), ...pieces];
	return [pieces.slice(0, pieces.length - parts + 1).join('|'), ...pieces.slice(pieces.length - parts + 1)];
}

/** Coupe au premier « | » : le premier morceau (code, type, chemin) n'en contient jamais. */
function splitFirst(key: string): [string, string] {
	const index = key.indexOf('|');
	return index === -1 ? [key, ''] : [key.slice(0, index), key.slice(index + 1)];
}

export type RowLabel = { label: string; detail?: string };

export function rowLabel(dimension: AnalyticsDimension | AnalyticsFilterDimension, key: string): RowLabel {
	switch (dimension) {
		case 'channel':
			return { label: CHANNEL_LABELS[key]?.() ?? key };
		case 'source':
			return { label: key === 'Direct' ? m.stats_channel_direct() : key };
		case 'network':
			return { label: NETWORK_LABELS[key]?.() ?? key };
		case 'device':
			return { label: DEVICE_LABELS[key]?.() ?? key };
		case 'country':
			return { label: `${flag(key)} ${countryName(key)}`.trim() };
		case 'region':
		case 'city': {
			const [code, place] = splitFirst(key);
			return { label: `${flag(code)} ${place}`.trim(), detail: countryName(code) };
		}
		case 'model': {
			const [brand, model] = splitFirst(key);
			return { label: model, detail: brand || undefined };
		}
		case 'language':
			return { label: languageName(key), detail: key };
		case 'click': {
			const [label, href, kind] = splitRight(key, 3);
			const kindLabel = LINK_KIND_LABELS[kind]?.();
			const detail = [kindLabel, href && !['mailto:', 'tel:', 'sms:'].includes(href) ? href : ''].filter(Boolean).join(' · ');
			return { label: label || m.stats_no_label(), detail: detail || undefined };
		}
		case 'contact': {
			const [kind, label] = splitFirst(key);
			return { label: LINK_KIND_LABELS[kind]?.() ?? kind, detail: label || undefined };
		}
		case 'form': {
			const [label, component, path] = splitRight(key, 3);
			return { label: label || component || m.stats_form(), detail: path };
		}
		case 'block': {
			const [path, component, id] = splitRight(key, 3);
			return { label: component || m.stats_block(), detail: `${path} · ${id}` };
		}
		case 'goal': {
			const [goal, label] = splitFirst(key);
			const subject = SUBJECT_LABELS[label];
			return { label: GOAL_LABELS[goal]?.() ?? goal, detail: subject ? subject() : label || undefined };
		}
		default:
			return { label: key };
	}
}

/** Dimensions qui peuvent filtrer tout le rapport d'un clic sur leur ligne. */
export function isFilterDimension(dimension: AnalyticsDimension): dimension is AnalyticsFilterDimension {
	return !['contact', 'outbound', 'download', 'form', 'goal'].includes(dimension);
}

export const FILTER_TITLES: Record<AnalyticsFilterDimension, Label> = {
	page: m.stats_filter_page,
	click: m.stats_filter_click,
	block: m.stats_filter_block,
	landing: m.stats_filter_landing,
	channel: m.stats_filter_channel,
	source: m.stats_filter_source,
	referrer: m.stats_filter_referrer,
	campaign: m.stats_filter_campaign,
	medium: m.stats_filter_medium,
	term: m.stats_filter_term,
	content: m.stats_filter_content,
	network: m.stats_filter_network,
	country: m.stats_filter_country,
	region: m.stats_filter_region,
	city: m.stats_filter_city,
	language: m.stats_filter_language,
	device: m.stats_filter_device,
	brand: m.stats_filter_brand,
	model: m.stats_filter_model,
	browser: m.stats_filter_browser,
	browser_version: m.stats_filter_browser_version,
	os: m.stats_filter_os,
	os_version: m.stats_filter_os_version,
	screen: m.stats_filter_screen
};

/** Indicateurs de la page : chiffres clés et courbe. */
export type MetricId =
	| 'visitors'
	| 'sessions'
	| 'pageviews'
	| 'clicks'
	| 'engagement'
	| 'bounceRate'
	| 'conversions'
	| 'contacts'
	| 'conversionRate';

export type MetricDefinition = {
	id: MetricId;
	label: Label;
	value: (metrics: AnalyticsMetrics) => number;
	format: (value: number) => string;
	/** Taux : l'écart avec la période précédente s'exprime en points. */
	isRate?: boolean;
	lowerIsBetter?: boolean;
	hint: Label;
};

const ratio = (numerator: number, denominator: number) => (denominator > 0 ? numerator / denominator : 0);

export const METRICS: MetricDefinition[] = [
	{
		id: 'visitors',
		label: m.stats_metric_visitors,
		value: (metrics) => metrics.visitors,
		format: formatNumber,
		hint: m.stats_metric_visitors_hint
	},
	{
		id: 'sessions',
		label: m.stats_metric_sessions,
		value: (metrics) => metrics.sessions,
		format: formatNumber,
		hint: m.stats_metric_sessions_hint
	},
	{
		id: 'pageviews',
		label: m.stats_metric_pageviews,
		value: (metrics) => metrics.pageviews,
		format: formatNumber,
		hint: m.stats_metric_pageviews_hint
	},
	{
		id: 'clicks',
		label: m.stats_metric_clicks,
		value: (metrics) => metrics.clicks,
		format: formatNumber,
		hint: m.stats_metric_clicks_hint
	},
	{
		id: 'engagement',
		label: m.stats_metric_engagement,
		value: (metrics) => ratio(metrics.engagedMs, metrics.sessions),
		format: formatDuration,
		hint: m.stats_metric_engagement_hint
	},
	{
		id: 'bounceRate',
		label: m.stats_metric_bounce,
		value: (metrics) => ratio(metrics.bounces, metrics.sessions),
		format: formatPercent,
		isRate: true,
		lowerIsBetter: true,
		hint: m.stats_metric_bounce_hint
	},
	{
		id: 'conversions',
		label: m.stats_metric_conversions,
		value: (metrics) => metrics.conversions,
		format: formatNumber,
		hint: m.stats_metric_conversions_hint
	},
	{
		id: 'contacts',
		label: m.stats_metric_contacts,
		value: (metrics) => metrics.contacts,
		format: formatNumber,
		hint: m.stats_metric_contacts_hint
	},
	{
		id: 'conversionRate',
		label: m.stats_metric_conversion_rate,
		value: (metrics) => ratio(metrics.converting, metrics.sessions),
		format: formatPercent,
		isRate: true,
		hint: m.stats_metric_conversion_rate_hint
	}
];

export type Delta = { text: string; direction: 'up' | 'down' | 'flat'; good: boolean | null };

export function deltaOf(metric: MetricDefinition, current: AnalyticsMetrics, previous: AnalyticsMetrics): Delta | null {
	const now = metric.value(current);
	const before = metric.value(previous);
	if (metric.isRate) {
		if (previous.sessions === 0) return null;
		const points = (now - before) * 100;
		const direction = Math.abs(points) < 0.05 ? 'flat' : points > 0 ? 'up' : 'down';
		return {
			text: m.stats_points({ value: `${points > 0 ? '+' : ''}${formatDecimal(points)}` }),
			direction,
			good: direction === 'flat' ? null : (direction === 'up') !== Boolean(metric.lowerIsBetter)
		};
	}
	if (before === 0) return null;
	const change = (now - before) / before;
	const direction = Math.abs(change) < 0.005 ? 'flat' : change > 0 ? 'up' : 'down';
	return {
		text: `${change > 0 ? '+' : ''}${formatPercent(change)}`,
		direction,
		good: direction === 'flat' ? null : (direction === 'up') !== Boolean(metric.lowerIsBetter)
	};
}

const dayFormat = perLocale((locale) => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' }));
const fullDayFormat = perLocale(
	(locale) => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
);
const monthFormat = perLocale((locale) => new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric', timeZone: 'UTC' }));
const hourFormat = perLocale((locale) => new Intl.DateTimeFormat(locale, { hour: 'numeric' }));

/** Libellé d'un point de courbe ; les heures (UTC) sont montrées à l'heure de l'administrateur. */
export function pointLabel(label: string): string {
	if (label.length === 13) return hourFormat().format(new Date(`${label}:00:00Z`));
	if (label.length === 7) return monthFormat().format(new Date(`${label}-01T00:00:00Z`));
	return dayFormat().format(new Date(`${label}T00:00:00Z`));
}

export function rangeLabel(range: { from: string; to: string }): string {
	const from = new Date(`${range.from}T00:00:00Z`);
	const to = new Date(`${range.to}T00:00:00Z`);
	return fullDayFormat().formatRange(from, to);
}

/** Valeur d'une mesure de vitesse : millisecondes en « 1,8 s » ou « 120 ms », CLS sans unité. */
export function formatVital(name: VitalName, value: number): string {
	if (name === 'cls') return clsFormat().format(value);
	return value >= 1000 ? `${formatDecimal(value / 1000)} s` : `${Math.round(value)} ms`;
}

function csvCell(value: string | number | null): string {
	if (value === null) return '';
	const text = String(value);
	return /[";,\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** CSV lisible par Excel dans la langue de l'administrateur : « , » en anglais, « ; » ailleurs, BOM UTF-8. */
export function toCsv(list: DimensionRows): string {
	const separator = getLocale() === 'en' ? ',' : ';';
	const label = (key: string) => {
		const { label: name, detail } = rowLabel(list.dimension, key);
		return [name, detail ?? ''];
	};
	let header: string[];
	let lines: Array<Array<string | number | null>>;
	if (list.kind === 'session') {
		header = [
			m.stats_csv_label(),
			m.stats_csv_detail(),
			m.stats_csv_key(),
			m.stats_metric_sessions(),
			m.stats_metric_visitors(),
			m.stats_metric_pageviews(),
			m.stats_csv_bounces(),
			m.stats_csv_total_time(),
			m.stats_csv_converting(),
			m.stats_metric_conversions()
		];
		lines = list.rows.map((row) => [
			...label(row.key),
			row.key,
			row.sessions,
			row.visitors,
			row.pageviews,
			row.bounces,
			Math.round(row.engagedMs / 1000),
			row.converting,
			row.conversions
		]);
	} else if (list.kind === 'page') {
		header = [
			m.stats_col_page(),
			m.stats_col_views(),
			m.stats_metric_visitors(),
			m.stats_col_entries(),
			m.stats_col_exits(),
			m.stats_csv_avg_time(),
			m.stats_csv_avg_scroll()
		];
		lines = list.rows.map((row) => [
			row.key,
			row.pageviews,
			row.visitors,
			row.entries,
			row.exits,
			row.avgEngagedMs === null ? null : Math.round(row.avgEngagedMs / 1000),
			row.avgScroll === null ? null : Math.round(row.avgScroll)
		]);
	} else {
		header = [
			m.stats_csv_label(),
			m.stats_csv_detail(),
			m.stats_csv_key(),
			m.stats_col_count(),
			m.stats_metric_visitors(),
			m.stats_metric_sessions()
		];
		lines = list.rows.map((row) => [...label(row.key), row.key, row.events, row.visitors, row.sessions]);
	}
	return `\uFEFF${[header, ...lines].map((line) => line.map(csvCell).join(separator)).join('\r\n')}\r\n`;
}
