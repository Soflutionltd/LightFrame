import { describe, expect, it } from 'vitest';
import { formatSiteDate, parseSiteSettings, resolveSiteSettings, siteOgLocale } from './site-settings';

function form(values: Record<string, string>): FormData {
	const data = new FormData();
	const base = { tagline: '', language: 'fr', timezone: 'Europe/Paris', dateStyle: 'long', postsPerPage: '10', inquiryEmail: '' };
	for (const [key, value] of Object.entries({ ...base, ...values })) data.set(key, value);
	return data;
}

describe('parseSiteSettings', () => {
	it('accepte un formulaire valide et normalise l’e-mail', () => {
		expect(parseSiteSettings(form({ tagline: '  Galerie d’art  ', inquiryEmail: 'Contact@Galerie-Exemple.fr' }))).toEqual({
			tagline: 'Galerie d’art',
			language: 'fr',
			translationEnabled: false,
			languages: [],
			autoDetectLanguage: false,
			timezone: 'Europe/Paris',
			dateStyle: 'long',
			postsPerPage: 10,
			inquiryEmail: 'contact@galerie-exemple.fr',
			comments: false
		});
	});

	it('valide le toggle traduction (minimum 1 langue) et la redirection automatique', () => {
		expect(() => parseSiteSettings(form({ translationEnabled: 'on' }))).toThrow();
		const enabled = form({ translationEnabled: 'on', autoDetectLanguage: 'on' });
		enabled.append('languages', 'en');
		enabled.append('languages', 'ja');
		expect(parseSiteSettings(enabled)).toMatchObject({
			translationEnabled: true,
			languages: ['en', 'ja'],
			autoDetectLanguage: true
		});
		const disabled = form({ translationEnabled: 'off', autoDetectLanguage: 'on' });
		disabled.append('languages', 'en');
		expect(parseSiteSettings(disabled)).toMatchObject({
			translationEnabled: false,
			languages: [],
			autoDetectLanguage: false
		});
	});

	it('garde les langues secondaires connues, sans la langue principale ni doublon', () => {
		const data = form({});
		for (const lang of ['en', 'fr', 'de', 'en']) data.append('languages', lang);
		expect(parseSiteSettings(data).languages).toEqual(['en', 'de']);
		const unknown = form({});
		unknown.append('languages', 'xx');
		expect(() => parseSiteSettings(unknown)).toThrow('Langue');
		expect(resolveSiteSettings({ language: 'de', languages: ['de', 'en', 'xx' as never] }).languages).toEqual(['en']);
	});

	it('refuse une langue, un fuseau, un format ou un nombre d’articles inconnus', () => {
		expect(() => parseSiteSettings(form({ language: 'xx' }))).toThrow('Langue');
		expect(() => parseSiteSettings(form({ timezone: 'Mars/Olympus' }))).toThrow('Fuseau');
		expect(() => parseSiteSettings(form({ dateStyle: 'full' }))).toThrow('Format');
		expect(() => parseSiteSettings(form({ postsPerPage: '0' }))).toThrow('articles');
		expect(() => parseSiteSettings(form({ postsPerPage: '2.5' }))).toThrow('articles');
	});

	it('refuse une adresse e-mail invalide et un slogan trop long', () => {
		expect(() => parseSiteSettings(form({ inquiryEmail: 'pas-une-adresse' }))).toThrow('e-mail');
		expect(() => parseSiteSettings(form({ tagline: 'x'.repeat(161) }))).toThrow('slogan');
	});
});

describe('formatSiteDate', () => {
	const iso = '2026-10-30T23:30:00.000Z';

	it('applique le fuseau du site', () => {
		expect(formatSiteDate(iso, { language: 'fr', timezone: 'Europe/Paris', dateStyle: 'iso' })).toBe('2026-10-31');
		expect(formatSiteDate(iso, { language: 'fr', timezone: 'America/New_York', dateStyle: 'iso' })).toBe('2026-10-30');
	});

	it('suit la langue et le format choisis', () => {
		expect(formatSiteDate(iso, { language: 'fr', timezone: 'UTC', dateStyle: 'long' })).toBe('30 octobre 2026');
		expect(formatSiteDate(iso, { language: 'fr', timezone: 'UTC', dateStyle: 'short' })).toBe('30/10/2026');
		expect(formatSiteDate(iso, { language: 'en', timezone: 'UTC', dateStyle: 'long' })).toBe('October 30, 2026');
	});

	it('lève une erreur sur une date illisible', () => {
		expect(() => formatSiteDate('demain', { language: 'fr', timezone: 'UTC', dateStyle: 'long' })).toThrow('Date invalide');
	});
});

describe('resolveSiteSettings', () => {
	it('complète les réglages absents par les valeurs par défaut', () => {
		expect(resolveSiteSettings({ language: 'en' })).toMatchObject({ language: 'en', timezone: 'Europe/Paris', postsPerPage: 10 });
		expect(siteOgLocale('en')).toBe('en_GB');
	});
});
