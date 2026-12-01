/**
 * LIGHTFRAME — Réglages généraux d'un site : valeurs par défaut, validation du formulaire,
 * format des dates affichées sur le site public.
 */

import { m } from '#lib/paraglide/messages.js';
import type { SiteSettings } from '#lib/types/index.js';

export const SITE_LANGUAGES = [
	{ id: 'fr', locale: 'fr_FR' },
	{ id: 'en', locale: 'en_GB' },
	{ id: 'es', locale: 'es_ES' },
	{ id: 'it', locale: 'it_IT' },
	{ id: 'de', locale: 'de_DE' },
	{ id: 'pt', locale: 'pt_PT' },
	{ id: 'nl', locale: 'nl_NL' }
] as const;

export type SiteLanguage = (typeof SITE_LANGUAGES)[number]['id'];

export const DATE_STYLES = ['long', 'short', 'iso'] as const;
export type DateStyle = (typeof DATE_STYLES)[number];

export const POSTS_PER_PAGE = { min: 1, max: 50 } as const;
const TAGLINE_MAX = 160;

export interface ResolvedSiteSettings {
	tagline: string;
	/** Langue principale : celle du contenu saisi, servie sans préfixe d'adresse. */
	language: SiteLanguage;
	/** Langues secondaires, servies sous `/<langue>/` avec les textes traduits. */
	languages: SiteLanguage[];
	timezone: string;
	dateStyle: DateStyle;
	postsPerPage: number;
	inquiryEmail: string;
	/** Commentaires ouverts sous les articles ; fermés par défaut. */
	comments: boolean;
}

export const DEFAULT_SITE_SETTINGS: ResolvedSiteSettings = {
	tagline: '',
	language: 'fr',
	languages: [],
	timezone: 'Europe/Paris',
	dateStyle: 'long',
	postsPerPage: 10,
	inquiryEmail: '',
	comments: false
};

export function resolveSiteSettings(settings: SiteSettings | undefined): ResolvedSiteSettings {
	const resolved = { ...DEFAULT_SITE_SETTINGS, ...settings };
	// La langue principale n'est jamais aussi une langue secondaire, et une langue inconnue est écartée.
	const known = new Set<string>(SITE_LANGUAGES.map((entry) => entry.id));
	resolved.languages = [...new Set(resolved.languages ?? [])].filter((lang) => known.has(lang) && lang !== resolved.language);
	return resolved;
}

export function isSiteLanguage(value: unknown): value is SiteLanguage {
	return typeof value === 'string' && SITE_LANGUAGES.some((entry) => entry.id === value);
}

/** Toutes les langues servies par le site, la principale en premier. */
export function siteLanguages(settings: Pick<ResolvedSiteSettings, 'language' | 'languages'>): SiteLanguage[] {
	return [settings.language, ...settings.languages];
}

/** Balise `og:locale` de la langue du site. */
export function siteOgLocale(language: SiteLanguage): string {
	return SITE_LANGUAGES.find((entry) => entry.id === language)?.locale ?? 'fr_FR';
}

export function isTimeZone(value: string): boolean {
	try {
		new Intl.DateTimeFormat('fr', { timeZone: value });
		return true;
	} catch {
		return false;
	}
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Valide les champs du formulaire Réglages ; lève une erreur au message affichable. */
export function parseSiteSettings(form: FormData): ResolvedSiteSettings {
	const text = (name: string) => String(form.get(name) ?? '').trim();

	const tagline = text('tagline');
	if (tagline.length > TAGLINE_MAX) throw new Error(m.set_err_tagline_long({ max: TAGLINE_MAX }));

	const language = text('language');
	if (!SITE_LANGUAGES.some((entry) => entry.id === language)) throw new Error(m.set_err_language());

	const languages = form.getAll('languages').map(String);
	if (!languages.every(isSiteLanguage)) throw new Error(m.set_err_language());

	const timezone = text('timezone');
	if (!isTimeZone(timezone)) throw new Error(m.set_err_timezone());

	const dateStyle = text('dateStyle');
	if (!(DATE_STYLES as readonly string[]).includes(dateStyle)) throw new Error(m.set_err_date_style());

	const postsPerPage = Number(text('postsPerPage'));
	if (!Number.isInteger(postsPerPage) || postsPerPage < POSTS_PER_PAGE.min || postsPerPage > POSTS_PER_PAGE.max) {
		throw new Error(m.set_err_posts({ min: POSTS_PER_PAGE.min, max: POSTS_PER_PAGE.max }));
	}

	const inquiryEmail = text('inquiryEmail').toLowerCase();
	if (inquiryEmail && !EMAIL.test(inquiryEmail)) throw new Error(m.set_err_inquiry_email());

	return {
		tagline,
		language: language as SiteLanguage,
		languages: [...new Set(languages)].filter((lang) => lang !== language) as SiteLanguage[],
		timezone,
		dateStyle: dateStyle as DateStyle,
		postsPerPage,
		inquiryEmail,
		comments: form.get('comments') === 'on'
	};
}

/** Date d'un contenu telle qu'affichée sur le site public (langue, fuseau et format du site). */
export function formatSiteDate(iso: string, settings: Pick<ResolvedSiteSettings, 'language' | 'timezone' | 'dateStyle'>): string {
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) throw new Error(`Date invalide : ${iso}`);
	if (settings.dateStyle === 'iso') {
		return new Intl.DateTimeFormat('en-CA', { timeZone: settings.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
	}
	return new Intl.DateTimeFormat(settings.language, { timeZone: settings.timezone, dateStyle: settings.dateStyle }).format(date);
}
