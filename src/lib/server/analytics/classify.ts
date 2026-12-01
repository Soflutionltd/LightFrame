/**
 * LIGHTFRAME - Statistiques : classement d'un événement (provenance, canal, appareil,
 * navigateur, lien cliqué). Fonctions pures, sans accès réseau ni base.
 */

export type Device = 'mobile' | 'tablet' | 'desktop';

export type UserAgentInfo = {
	device: Device;
	/** Fabricant (Apple, Samsung, Google…), quand il se déduit de l'appareil. */
	brand: string | null;
	/** Modèle : « iPhone », « iPad », « Pixel 8 », ou la référence Android (SM-S918B). */
	model: string | null;
	browser: string;
	browserVersion: string | null;
	os: string;
	osVersion: string | null;
};

/**
 * Indications envoyées par les navigateurs Chromium (`navigator.userAgentData`) :
 * le modèle et la version du système, que leur user-agent réduit ne donne plus.
 */
export type ClientHints = { model?: string | null; platformVersion?: string | null };

const BOT_PATTERN =
	/bot|crawl|spider|slurp|scrap|fetch|preview|headless|lighthouse|pagespeed|pingdom|uptime|monitor|facebookexternalhit|embedly|quora link|whatsapp|telegram|discord|curl|wget|python|httpclient|axios|node-fetch|go-http|java\/|okhttp|phantom|selenium|puppeteer|playwright/i;

/** Robots, aperçus de liens et clients HTTP : jamais comptés. */
export function isBot(userAgent: string): boolean {
	return userAgent.trim() === '' || BOT_PATTERN.test(userAgent);
}

function major(version: string | undefined | null): string | null {
	const head = version?.split(/[._]/)[0];
	return head && /^\d+$/.test(head) ? String(Number(head)) : null;
}

/** Navigateurs intégrés aux applications : le trafic des réseaux sociaux passe par eux. */
const IN_APP_BROWSERS: ReadonlyArray<readonly [RegExp, string]> = [
	[/Instagram/, 'Instagram (app)'],
	[/FBAN|FBAV|FB_IAB|FBIOS/, 'Facebook (app)'],
	[/musical_ly|BytedanceWebview|TikTok/i, 'TikTok (app)'],
	[/LinkedInApp/, 'LinkedIn (app)'],
	[/Snapchat/, 'Snapchat (app)'],
	[/Pinterest/, 'Pinterest (app)'],
	[/Line\//, 'LINE (app)'],
	[/GSA\//, 'Google (app)']
];

function parseBrowser(ua: string): { browser: string; browserVersion: string | null } {
	for (const [pattern, name] of IN_APP_BROWSERS) {
		if (pattern.test(ua)) return { browser: name, browserVersion: null };
	}
	const versioned: ReadonlyArray<readonly [RegExp, string]> = [
		[/Edg(?:e|A|iOS)?\/([\d.]+)/, 'Edge'],
		[/(?:OPR|Opera)\/([\d.]+)/, 'Opera'],
		[/SamsungBrowser\/([\d.]+)/, 'Samsung Internet'],
		[/(?:Firefox|FxiOS)\/([\d.]+)/, 'Firefox'],
		[/(?:Chrome|CriOS)\/([\d.]+)/, 'Chrome']
	];
	for (const [pattern, name] of versioned) {
		const match = ua.match(pattern);
		if (match) return { browser: name, browserVersion: major(match[1]) };
	}
	if (/Safari\//.test(ua)) {
		return { browser: 'Safari', browserVersion: major(ua.match(/Version\/([\d.]+)/)?.[1]) };
	}
	return { browser: 'Autre', browserVersion: null };
}

/** Préfixe de référence Android → fabricant. L'ordre compte : le premier qui correspond gagne. */
const ANDROID_BRANDS: ReadonlyArray<readonly [RegExp, string]> = [
	[/^(SM-|GT-|SCH-|SGH-|Galaxy)/i, 'Samsung'],
	[/^Pixel/i, 'Google'],
	[/^(Redmi|POCO|Mi |MI |Xiaomi|M2\d{3}|2\d{3}[0-9A-Z]{4,}|2\d{7,})/, 'Xiaomi'],
	[/^(CPH|OPPO|PH[A-Z]\d{3})/i, 'OPPO'],
	[/^RMX/i, 'realme'],
	[/^(V2\d{3}|vivo)/i, 'vivo'],
	[/^(ONEPLUS|[A-Z]{2}2\d{3}$)/i, 'OnePlus'],
	[/^(moto|motorola|XT\d{4})/i, 'Motorola'],
	[/^(HUAWEI|[A-Z]{3}-[A-Z]{1,3}\d{1,2}[A-Z]?$)/, 'Huawei'],
	[/^HONOR/i, 'Honor'],
	[/^(Nokia|TA-\d{4})/i, 'Nokia'],
	[/^(XQ-|SO-\d|Xperia)/i, 'Sony'],
	[/^(LM-|LG-)/i, 'LG'],
	[/^(ASUS|ZenFone|ROG)/i, 'ASUS'],
	[/^FP\d/i, 'Fairphone'],
	[/^(Nothing|A0\d{2}$)/i, 'Nothing'],
	[/^(KF[A-Z]{2,4})/, 'Amazon'],
	[/^(Lenovo|TB-)/i, 'Lenovo'],
	[/^(TCL|Alcatel|\d{4}[A-Z]$)/i, 'TCL']
];

function androidModel(ua: string, hint: string | null | undefined): string | null {
	const fromHint = hint?.trim();
	if (fromHint) return fromHint.slice(0, 40);
	const match = ua.match(/Android [\d.]+;(?: [a-z]{2}[-_][a-zA-Z]{2};)? ([^;)]+?)(?: Build\/[^;)]*)?[;)]/);
	const model = match?.[1]?.trim();
	// Chrome réduit son user-agent à « Android 10; K » : la vraie référence n'y est plus.
	if (!model || model === 'K' || /^(Linux|U|wv|Mobile)$/.test(model)) return null;
	return model.slice(0, 40);
}

function androidBrand(model: string | null): string | null {
	if (!model) return null;
	for (const [pattern, brand] of ANDROID_BRANDS) {
		if (pattern.test(model)) return brand;
	}
	return null;
}

export function parseUserAgent(userAgent: string, hints: ClientHints = {}): UserAgentInfo {
	const ua = userAgent;
	const platformMajor = major(hints.platformVersion);
	const { browser, browserVersion } = parseBrowser(ua);

	let os = 'Autre';
	let osVersion: string | null = null;
	let brand: string | null = null;
	let model: string | null = null;

	if (/iPhone|iPad|iPod/.test(ua)) {
		os = 'iOS';
		brand = 'Apple';
		model = /iPad/.test(ua) ? 'iPad' : /iPod/.test(ua) ? 'iPod' : 'iPhone';
		const fromOs = ua.match(/OS (\d+)[_.](\d+)/);
		const safari = Number(major(ua.match(/Version\/([\d.]+)/)?.[1]) ?? 0);
		// Depuis iOS 26, Safari fige la version du système dans son user-agent ; la sienne suit iOS.
		osVersion = safari >= 26 ? String(safari) : fromOs ? `${Number(fromOs[1])}.${Number(fromOs[2])}` : null;
	} else if (/Android/.test(ua)) {
		os = 'Android';
		model = androidModel(ua, hints.model);
		brand = androidBrand(model);
		const fromUa = ua.match(/Android (\d+(?:\.\d+)?)/)?.[1] ?? null;
		const reduced = /Android 10; K\)/.test(ua);
		osVersion = platformMajor ?? (reduced ? null : major(fromUa));
	} else if (/CrOS/.test(ua)) {
		os = 'ChromeOS';
		brand = 'Chromebook';
	} else if (/Windows/.test(ua)) {
		os = 'Windows';
		// « Windows NT 10.0 » vaut pour Windows 10 et 11 ; seule l'indication Chromium les distingue.
		if (platformMajor !== null) osVersion = Number(platformMajor) >= 13 ? '11' : '10';
		else if (/Windows NT 6\.1/.test(ua)) osVersion = '7';
		else if (/Windows NT 6\.[23]/.test(ua)) osVersion = '8';
	} else if (/Mac OS X|Macintosh/.test(ua)) {
		os = 'macOS';
		brand = 'Apple';
		model = 'Mac';
		// Les navigateurs figent « 10_15_7 » ; seule l'indication Chromium donne la vraie version.
		osVersion = platformMajor;
	} else if (/Linux/.test(ua)) {
		os = 'Linux';
	}

	let device: Device = 'desktop';
	if (/iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua)) || /^KF/.test(model ?? '')) {
		device = 'tablet';
	} else if (/Mobi|iPhone|iPod|Android/.test(ua)) {
		device = 'mobile';
	}

	return { device, brand, model, browser, browserVersion, os, osVersion };
}

/** Domaine de référence → nom de source lisible. L'ordre compte : le premier suffixe trouvé gagne. */
const KNOWN_SOURCES: ReadonlyArray<readonly [string, string]> = [
	['facebook.com', 'Facebook'],
	['fb.me', 'Facebook'],
	['fb.com', 'Facebook'],
	['instagram.com', 'Instagram'],
	['threads.net', 'Threads'],
	['messenger.com', 'Messenger'],
	['whatsapp.com', 'WhatsApp'],
	['linkedin.com', 'LinkedIn'],
	['lnkd.in', 'LinkedIn'],
	['t.co', 'X'],
	['twitter.com', 'X'],
	['x.com', 'X'],
	['youtube.com', 'YouTube'],
	['youtu.be', 'YouTube'],
	['pinterest.com', 'Pinterest'],
	['pinterest.fr', 'Pinterest'],
	['pin.it', 'Pinterest'],
	['tiktok.com', 'TikTok'],
	['snapchat.com', 'Snapchat'],
	['reddit.com', 'Reddit'],
	['chatgpt.com', 'ChatGPT'],
	['openai.com', 'ChatGPT'],
	['perplexity.ai', 'Perplexity'],
	['claude.ai', 'Claude'],
	['gemini.google.com', 'Gemini'],
	['copilot.microsoft.com', 'Copilot'],
	['mail.google.com', 'Gmail'],
	['outlook.live.com', 'Outlook'],
	['bing.com', 'Bing'],
	['duckduckgo.com', 'DuckDuckGo'],
	['ecosia.org', 'Ecosia'],
	['qwant.com', 'Qwant'],
	['search.brave.com', 'Brave Search'],
	['search.yahoo.com', 'Yahoo'],
	['yahoo.com', 'Yahoo'],
	['yandex.ru', 'Yandex'],
	['yandex.com', 'Yandex'],
	['baidu.com', 'Baidu']
];

const SOURCE_ALIASES: Record<string, string> = {
	fb: 'Facebook',
	facebook: 'Facebook',
	ig: 'Instagram',
	instagram: 'Instagram',
	google: 'Google',
	bing: 'Bing',
	linkedin: 'LinkedIn',
	twitter: 'X',
	x: 'X',
	tiktok: 'TikTok',
	youtube: 'YouTube',
	pinterest: 'Pinterest',
	snapchat: 'Snapchat',
	newsletter: 'Newsletter',
	email: 'E-mail',
	chatgpt: 'ChatGPT',
	'chatgpt.com': 'ChatGPT',
	perplexity: 'Perplexity'
};

const SEARCH_SOURCES = new Set([
	'Google',
	'Bing',
	'DuckDuckGo',
	'Ecosia',
	'Qwant',
	'Brave Search',
	'Yahoo',
	'Yandex',
	'Baidu'
]);
const SOCIAL_SOURCES = new Set([
	'Facebook',
	'Instagram',
	'Threads',
	'Messenger',
	'WhatsApp',
	'LinkedIn',
	'X',
	'YouTube',
	'Pinterest',
	'TikTok',
	'Snapchat',
	'Reddit'
]);
const AI_SOURCES = new Set(['ChatGPT', 'Perplexity', 'Claude', 'Gemini', 'Copilot']);
const EMAIL_SOURCES = new Set(['Gmail', 'Outlook', 'Newsletter', 'E-mail']);

function matchesDomain(host: string, domain: string): boolean {
	return host === domain || host.endsWith(`.${domain}`);
}

/** Nom lisible d'un domaine de référence (Google sur tous ses domaines nationaux). */
export function sourceFromHost(host: string): string {
	const clean = host.toLowerCase().replace(/^www\./, '');
	for (const [domain, label] of KNOWN_SOURCES) {
		if (matchesDomain(clean, domain)) return label;
	}
	if (/(^|\.)google\.[a-z.]+$/.test(clean)) return 'Google';
	return clean;
}

export function sourceFromUtm(utmSource: string): string {
	const clean = utmSource.trim().toLowerCase();
	return SOURCE_ALIASES[clean] ?? clean;
}

/** Identifiants de clic ajoutés aux liens par les régies publicitaires et les réseaux. */
const CLICK_IDS: ReadonlyArray<readonly [string, string]> = [
	['gclid', 'google_ads'],
	['gbraid', 'google_ads'],
	['wbraid', 'google_ads'],
	['dclid', 'google_ads'],
	['fbclid', 'meta'],
	['msclkid', 'microsoft_ads'],
	['ttclid', 'tiktok'],
	['li_fat_id', 'linkedin'],
	['twclid', 'x'],
	['ScCid', 'snapchat'],
	['epik', 'pinterest']
];

export function clickNetwork(params: URLSearchParams): string | null {
	for (const [param, network] of CLICK_IDS) {
		if (params.has(param)) return network;
	}
	return null;
}

const CLICK_NETWORK_SOURCES: Record<string, string> = {
	google_ads: 'Google',
	meta: 'Facebook',
	microsoft_ads: 'Bing',
	tiktok: 'TikTok',
	linkedin: 'LinkedIn',
	x: 'X',
	snapchat: 'Snapchat',
	pinterest: 'Pinterest'
};

/**
 * Canaux, sur le modèle des « groupes de canaux par défaut » de Google Analytics 4.
 * `fbclid` n'en fait pas une publicité : Facebook l'ajoute aussi aux liens des publications.
 */
export type Channel =
	| 'direct'
	| 'organic_search'
	| 'paid_search'
	| 'organic_social'
	| 'paid_social'
	| 'email'
	| 'ai'
	| 'display'
	| 'referral'
	| 'other';

const PAID_MEDIUM = /^(cpc|ppc|cpm|cpv|cpa|paid.*|.*_paid|ads?|retargeting|sponsored)$/;
const DISPLAY_MEDIUM = /^(display|banner|cpm|interstitial|expandable)$/;
const SOCIAL_MEDIUM = /^(social|social-network|social-media|social_media|sm|social network|organic_social)$/;
const EMAIL_MEDIUM = /^(email|e-mail|e_mail|e mail|newsletter|mail)$/;
const ADS_ONLY_NETWORKS = new Set(['google_ads', 'microsoft_ads', 'tiktok', 'linkedin', 'x', 'snapchat', 'pinterest']);

export function channelOf(
	source: string | null,
	utmMedium: string | null,
	network: string | null,
	hasUtm: boolean
): Channel {
	const medium = utmMedium ?? '';
	const name = source ?? 'Direct';
	const isSearch = SEARCH_SOURCES.has(name);
	const isSocial = SOCIAL_SOURCES.has(name);
	const paid = PAID_MEDIUM.test(medium) || (network !== null && ADS_ONLY_NETWORKS.has(network));

	if (DISPLAY_MEDIUM.test(medium)) return 'display';
	if (paid) {
		if (isSocial || network === 'meta' || /social/.test(medium)) return 'paid_social';
		if (isSearch || network === 'google_ads' || network === 'microsoft_ads') return 'paid_search';
		return 'other';
	}
	if (EMAIL_MEDIUM.test(medium) || EMAIL_SOURCES.has(name)) return 'email';
	if (AI_SOURCES.has(name)) return 'ai';
	if (isSocial || SOCIAL_MEDIUM.test(medium)) return 'organic_social';
	if (isSearch || medium === 'organic') return 'organic_search';
	if (name === 'Direct' && !hasUtm) return 'direct';
	if (hasUtm) return 'other';
	return 'referral';
}

export type Attribution = {
	/** Domaine de référence externe, ou null (accès direct ou navigation interne). */
	referrer: string | null;
	/** Source de la visite ; null quand la page vient d'une autre page du même site. */
	source: string | null;
	/** Canal de la visite ; null quand la page vient d'une autre page du même site. */
	channel: Channel | null;
	utmMedium: string | null;
	utmCampaign: string | null;
	utmTerm: string | null;
	utmContent: string | null;
	clickNetwork: string | null;
};

function cut(value: string | null, max: number): string | null {
	if (value === null) return null;
	const trimmed = value.trim();
	return trimmed === '' ? null : trimmed.slice(0, max);
}

/**
 * D'où vient la page vue : UTM d'abord, puis identifiant de clic publicitaire, puis
 * domaine de référence. Sans référent, c'est un accès direct.
 */
export function attribute(pageUrl: URL, referrerUrl: string, siteHost: string): Attribution {
	const params = pageUrl.searchParams;
	const network = clickNetwork(params);
	const utmSource = cut(params.get('utm_source'), 80);
	const utmMedium = cut(params.get('utm_medium'), 80)?.toLowerCase() ?? null;
	const utmCampaign = cut(params.get('utm_campaign'), 120);
	const utmTerm = cut(params.get('utm_term'), 120);
	const utmContent = cut(params.get('utm_content'), 120);
	const hasUtm = utmSource !== null || utmMedium !== null || utmCampaign !== null;

	let referrerHost: string | null = null;
	let internal = false;
	if (referrerUrl) {
		try {
			const ref = new URL(referrerUrl);
			if (ref.protocol === 'http:' || ref.protocol === 'https:') {
				const host = ref.hostname.toLowerCase();
				if (host === siteHost.toLowerCase()) internal = true;
				else referrerHost = host.replace(/^www\./, '').slice(0, 120);
			}
		} catch {
			referrerHost = null;
		}
	}

	let source: string | null;
	if (utmSource) source = sourceFromUtm(utmSource);
	else if (network) source = CLICK_NETWORK_SOURCES[network] ?? network;
	else if (referrerHost) source = sourceFromHost(referrerHost);
	else if (internal && !hasUtm) source = null;
	else source = 'Direct';

	const trimmedSource = source === null ? null : source.slice(0, 80);
	return {
		referrer: referrerHost,
		source: trimmedSource,
		channel: trimmedSource === null ? null : channelOf(trimmedSource, utmMedium, network, hasUtm),
		utmMedium,
		utmCampaign,
		utmTerm,
		utmContent,
		clickNetwork: network
	};
}

/**
 * Cible d'un clic, sans donnée personnelle : on garde le chemin d'un lien interne,
 * le domaine et le chemin d'un lien externe, et seulement le type d'un lien mailto ou tel.
 */
export function sanitizeHref(href: string, siteHost: string): string | null {
	const raw = href.trim();
	if (!raw) return null;
	if (/^mailto:/i.test(raw)) return 'mailto:';
	if (/^tel:/i.test(raw)) return 'tel:';
	if (/^sms:/i.test(raw)) return 'sms:';
	try {
		const url = new URL(raw);
		if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
		const host = url.hostname.toLowerCase();
		const target = host === siteHost.toLowerCase() ? url.pathname : `${host.replace(/^www\./, '')}${url.pathname}`;
		return target.slice(0, 200);
	} catch {
		return null;
	}
}

export type LinkKind = 'internal' | 'outbound' | 'download' | 'email' | 'phone' | 'sms' | 'whatsapp';

/** Clics qui valent une prise de contact. */
export const CONTACT_LINK_KINDS: readonly LinkKind[] = ['email', 'phone', 'sms', 'whatsapp'];

const DOWNLOAD_EXTENSION =
	/\.(pdf|zip|rar|7z|gz|docx?|xlsx?|pptx?|odt|ods|odp|csv|txt|rtf|epub|mp3|wav|m4a|mp4|mov|avi|dmg|exe|msi|pkg|apk|ics|vcf|key|numbers|pages)$/i;

/** Nature du lien cliqué, à partir de sa cible déjà nettoyée par `sanitizeHref`. */
export function linkKind(target: string | null): LinkKind | null {
	if (target === null) return null;
	if (target === 'mailto:') return 'email';
	if (target === 'tel:') return 'phone';
	if (target === 'sms:') return 'sms';
	if (/^(wa\.me|api\.whatsapp\.com|web\.whatsapp\.com|chat\.whatsapp\.com)(\/|$)/.test(target)) return 'whatsapp';
	if (DOWNLOAD_EXTENSION.test(target)) return 'download';
	return target.startsWith('/') ? 'internal' : 'outbound';
}

/**
 * Libellé d'un bouton ou d'un lien, sans adresse e-mail ni numéro de téléphone
 * (un lien mailto affiche souvent l'adresse elle-même).
 */
export function maskContactDetails(label: string): string {
	return label
		.replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '[e-mail]')
		.replace(/\+?\d[\d\s.()-]{6,}\d/g, (match) =>
			match.replace(/\D/g, '').length >= 9 ? '[téléphone]' : match
		);
}

/** Langue du navigateur, normalisée (fr-FR, en, pt-BR) ; null si la valeur est invalide. */
export function normalizeLanguage(raw: string | null | undefined): string | null {
	const value = raw?.trim() ?? '';
	if (!/^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})?$/.test(value)) return null;
	const [primary, region] = value.split('-');
	return region ? `${primary.toLowerCase()}-${region.length === 2 ? region.toUpperCase() : region}` : primary.toLowerCase();
}

/** Résolution d'écran en points CSS (« 393×852 ») ; null si les valeurs sont absurdes. */
export function screenSize(width: number | undefined, height: number | undefined): string | null {
	if (!Number.isInteger(width) || !Number.isInteger(height)) return null;
	const w = width as number;
	const h = height as number;
	if (w < 100 || h < 100 || w > 10000 || h > 10000) return null;
	return `${w}×${h}`;
}

/** Heure (0 à 23) et jour de la semaine (0 = lundi) à l'heure locale du visiteur. */
export function localTime(date: Date, timeZone: string | null | undefined): { hour: number; weekday: number } {
	const format = (zone: string) =>
		new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', hourCycle: 'h23', weekday: 'short' })
			.formatToParts(date);
	let parts: Intl.DateTimeFormatPart[];
	try {
		parts = format(timeZone || 'UTC');
	} catch {
		parts = format('UTC');
	}
	const hour = Number(parts.find((part) => part.type === 'hour')?.value ?? 0) % 24;
	const weekdayName = parts.find((part) => part.type === 'weekday')?.value ?? 'Mon';
	const weekday = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(weekdayName);
	return { hour, weekday: weekday < 0 ? 0 : weekday };
}

/** Jour UTC au format AAAA-MM-JJ. */
export function utcDay(date: Date): string {
	return date.toISOString().slice(0, 10);
}

export function shiftDay(day: string, deltaDays: number): string {
	const date = new Date(`${day}T00:00:00Z`);
	date.setUTCDate(date.getUTCDate() + deltaDays);
	return utcDay(date);
}

/** Nombre de jours de `from` à `to`, bornes comprises. */
export function daysBetween(from: string, to: string): number {
	return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}
