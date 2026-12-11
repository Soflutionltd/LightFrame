/**
 * LIGHTFRAME — Langue d'une adresse publique : `/en/contact` est la page Contact en anglais.
 *
 * Partagé par le serveur et le navigateur (réécriture d'adresse), sans dépendance lourde.
 */

/** Les 7 langues européennes les plus courantes, proposées en premier dans les réglages. */
export const POPULAR_CONTENT_LANGS = ['fr', 'en', 'es', 'it', 'de', 'pt', 'nl'] as const;

/** Langues supplémentaires toutes supportées par le serveur de traduction Lingojet. */
export const EXTRA_CONTENT_LANGS = [
	'pl',
	'sv',
	'da',
	'nb',
	'fi',
	'cs',
	'el',
	'tr',
	'ro',
	'hu',
	'bg',
	'hr',
	'sk',
	'sl',
	'uk',
	'ru',
	'ar',
	'ja',
	'ko',
	'vi'
] as const;

/** Codes des langues de site ; même liste que SITE_LANGUAGES (#lib/utils/site-settings). */
export const CONTENT_LANGS = [...POPULAR_CONTENT_LANGS, ...EXTRA_CONTENT_LANGS] as const;

export type ContentLang = (typeof CONTENT_LANGS)[number];

/** Drapeau représentatif de chaque langue pour le sélecteur d'en-tête. */
export const CONTENT_LANG_FLAGS: Record<ContentLang, string> = {
	fr: '🇫🇷',
	en: '🇬🇧',
	es: '🇪🇸',
	it: '🇮🇹',
	de: '🇩🇪',
	pt: '🇵🇹',
	nl: '🇳🇱',
	pl: '🇵🇱',
	sv: '🇸🇪',
	da: '🇩🇰',
	nb: '🇳🇴',
	fi: '🇫🇮',
	cs: '🇨🇿',
	el: '🇬🇷',
	tr: '🇹🇷',
	ro: '🇷🇴',
	hu: '🇭🇺',
	bg: '🇧🇬',
	hr: '🇭🇷',
	sk: '🇸🇰',
	sl: '🇸🇮',
	uk: '🇺🇦',
	ru: '🇷🇺',
	ar: '🇸🇦',
	ja: '🇯🇵',
	ko: '🇰🇷',
	vi: '🇻🇳'
};

export function languageFlag(lang: string): string {
	return CONTENT_LANG_FLAGS[lang as ContentLang] ?? '🌐';
}

const PREFIX = new RegExp(`^/(${CONTENT_LANGS.join('|')})(?=/|$)`);

/**
 * Langue annoncée par le premier segment d'une adresse du site public, ou null. Un préfixe devant
 * l'administration, l'API ou un fichier (`/en/api/…`) n'est pas une langue : l'adresse n'est pas
 * réécrite, et les contrôles faits sur le chemin (double authentification, journal) s'appliquent.
 */
export function contentLangOf(pathname: string): string | null {
	const lang = PREFIX.exec(pathname)?.[1];
	if (!lang) return null;
	const rest = pathname.replace(PREFIX, '') || '/';
	return isLocalizablePath(rest) ? lang : null;
}

/** Adresse sans son préfixe de langue (`/en/contact` → `/contact`, `/en` → `/`). */
export function stripLangPrefix(pathname: string): string {
	const stripped = pathname.replace(PREFIX, '');
	return stripped === '' ? '/' : stripped;
}

/** Chemins jamais traduits : fichiers, médias, administration, services. */
const UNTOUCHED = /^\/(r2|api|admin|app|sites|lf-preview|lf-design|lf-speed|setup|updates|download|login|signup|reset-password|forgot-password|verify|2fa-setup|super-admin|_app)(\/|$)/;

export function isLocalizablePath(path: string): boolean {
	if (!path.startsWith('/') || path.startsWith('//')) return false;
	if (UNTOUCHED.test(path)) return false;
	const last = path.split('/').pop() ?? '';
	return !/\.[a-z0-9]{2,5}$/i.test(last);
}
