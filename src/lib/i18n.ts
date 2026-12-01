import { cookieName, getLocale, isLocale, locales, type Locale } from '#lib/paraglide/runtime.js';

export { cookieName as LOCALE_COOKIE, getLocale, isLocale, locales, type Locale };

/** Nom de chaque langue dans cette langue : on reconnaît la sienne même si l'interface est dans une autre. */
export const LOCALE_NAMES: Record<Locale, string> = {
	en: 'English',
	fr: 'Français',
	de: 'Deutsch',
	it: 'Italiano',
	es: 'Español',
	pt: 'Português'
};

/** Libellé repris au milieu d'une phrase : minuscule, sauf en allemand où les noms gardent leur majuscule. */
export function inSentence(label: string, locale: Locale = getLocale()): string {
	return locale === 'de' ? label : label.toLocaleLowerCase(locale);
}

/** Taille de fichier avec l'unité de la langue : « 45 ko », « 2,4 MB ». */
export function fileSize(bytes: number, locale: Locale = getLocale()): string {
	const [value, unit] =
		bytes < 1024 ? [bytes, 'byte'] : bytes < 1024 ** 2 ? [bytes / 1024, 'kilobyte'] : [bytes / 1024 ** 2, 'megabyte'];
	return new Intl.NumberFormat(locale, {
		style: 'unit',
		unit,
		unitDisplay: 'short',
		maximumFractionDigits: unit === 'megabyte' ? 1 : 0
	}).format(value);
}

const MINUTE = 60_000;

/** « il y a 5 min », « avant-hier », puis la date courte au-delà de 30 jours. */
export function relativeTime(iso: string, locale: Locale = getLocale(), now: number = Date.now()): string {
	const date = new Date(iso);
	if (!iso || Number.isNaN(date.getTime())) return '—';
	const relative = new Intl.RelativeTimeFormat(locale, { style: 'short', numeric: 'auto' });
	const minutes = Math.round((now - date.getTime()) / MINUTE);
	if (minutes < 1) return relative.format(0, 'second');
	if (minutes < 60) return relative.format(-minutes, 'minute');
	const hours = Math.round(minutes / 60);
	if (hours < 24) return relative.format(-hours, 'hour');
	const days = Math.round(hours / 24);
	if (days < 30) return relative.format(-days, 'day');
	return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(date);
}
