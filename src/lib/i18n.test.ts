import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { locales } from '#lib/paraglide/runtime.js';
import { fileSize, relativeTime } from '#lib/i18n.js';

type Catalog = Record<string, unknown>;

function catalog(locale: string): Catalog {
	const { $schema: _schema, ...messages } = JSON.parse(readFileSync(`messages/${locale}.json`, 'utf8')) as Catalog;
	return messages;
}

/** Variables utilisées par un message, variantes de pluriel comprises. */
function placeholders(message: unknown): string[] {
	const found = new Set<string>();
	const visit = (value: unknown) => {
		if (typeof value === 'string') {
			for (const match of value.matchAll(/\{(\w+)\}/g)) found.add(match[1]);
		} else if (Array.isArray(value)) {
			value.forEach(visit);
		} else if (value && typeof value === 'object') {
			Object.values(value).forEach(visit);
		}
	};
	visit(message);
	return [...found].sort();
}

function emptyTexts(message: unknown): boolean {
	if (typeof message === 'string') return message.trim() === '';
	if (Array.isArray(message)) return message.some(emptyTexts);
	if (message && typeof message === 'object') return Object.values(message).some(emptyTexts);
	return true;
}

const reference = catalog('en');

describe('traductions', () => {
	it.each(locales.filter((locale) => locale !== 'en'))('%s a exactement les mêmes textes que l’anglais', (locale) => {
		const messages = catalog(locale);
		expect(Object.keys(messages).sort()).toEqual(Object.keys(reference).sort());
	});

	it.each([...locales])('%s : aucun texte vide, mêmes variables que l’anglais', (locale) => {
		const messages = catalog(locale);
		for (const [key, message] of Object.entries(messages)) {
			expect(emptyTexts(message), `${locale}.${key} est vide`).toBe(false);
			expect(placeholders(message), `${locale}.${key}`).toEqual(placeholders(reference[key]));
		}
	});
});

describe('fileSize', () => {
	const plain = (text: string) => text.replace(/\s/g, ' ');

	it('écrit la taille avec l’unité de la langue', () => {
		expect(plain(fileSize(45 * 1024, 'fr'))).toBe('45 ko');
		expect(plain(fileSize(2.4 * 1024 ** 2, 'fr'))).toBe('2,4 Mo');
		expect(plain(fileSize(2.4 * 1024 ** 2, 'en'))).toBe('2.4 MB');
	});
});

describe('relativeTime', () => {
	const now = Date.parse('2026-10-31T12:00:00Z');
	const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
	/** Intl sépare par des espaces insécables : on compare le texte, pas le type d’espace. */
	const said = (iso: string, locale: Parameters<typeof relativeTime>[1]) => relativeTime(iso, locale, now).replace(/\s/g, ' ');

	it('dit le temps écoulé dans la langue demandée', () => {
		expect(said(ago(5), 'fr')).toBe('il y a 5 min');
		expect(said(ago(180), 'fr')).toBe('il y a 3 h');
		expect(said(ago(5), 'de')).toBe('vor 5 Min.');
		expect(said(ago(0), 'es')).toBe('ahora');
	});

	it('passe à la date au-delà de 30 jours et rend un tiret pour une date illisible', () => {
		expect(said(ago(60 * 24 * 40), 'fr')).toBe('21 sept.');
		expect(said('', 'fr')).toBe('—');
		expect(said('pas une date', 'fr')).toBe('—');
	});
});
