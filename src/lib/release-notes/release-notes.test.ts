import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { locales } from '#lib/paraglide/runtime.js';
import { RELEASE_NOTES, installedNotes, parseReleaseNotes } from './index';

const installed = (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version;

describe('nouveautés des mises à jour', () => {
	it('a des notes pour la version installée', () => {
		// Garde-fou de publication : une version sans notes laisserait la fenêtre « Nouveautés » en retard.
		expect(RELEASE_NOTES.map((notes) => notes.version)).toContain(installed);
	});

	it('est rédigée dans les six langues, sans texte vide', () => {
		for (const notes of RELEASE_NOTES) {
			expect(notes.items.length, notes.version).toBeGreaterThan(0);
			for (const item of notes.items) {
				for (const locale of locales) {
					expect(item.title[locale]?.trim(), `${notes.version} titre ${locale}`).toBeTruthy();
					expect(item.text[locale]?.trim(), `${notes.version} texte ${locale}`).toBeTruthy();
				}
			}
			expect(parseReleaseNotes(notes, locales), notes.version).not.toBeNull();
		}
	});

	it('range les versions de la plus récente à la plus ancienne et tait celles à venir', () => {
		const versions = RELEASE_NOTES.map((notes) => notes.version);
		expect(versions).toEqual([...versions].sort((a, b) => b.localeCompare(a, undefined, { numeric: true })));
		expect(installedNotes('1.3.0', 'fr').map((notes) => notes.version)).toEqual(['1.3.0', '1.2.0', '1.1.0']);
		expect(installedNotes('1.3.0', 'en')[0].items[0].title).toBe('Cookie-free statistics');
	});

	it('refuse des notes incomplètes venues du service central', () => {
		expect(parseReleaseNotes(null, locales)).toBeNull();
		expect(parseReleaseNotes({ version: '9.0.0', items: [] }, locales)).toBeNull();
		expect(parseReleaseNotes({ version: '9.0.0', items: [{ title: { fr: 'Titre' }, text: { fr: 'Texte' } }] }, locales)).toBeNull();
	});
});
