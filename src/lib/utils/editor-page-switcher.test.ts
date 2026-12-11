import { describe, expect, it } from 'vitest';
import {
	buildEditorPageGroups,
	matchesEditorNavQuery,
	normalizeInternalPath,
	type EditorNavPage
} from './editor-page-switcher.js';

const PAGES: EditorNavPage[] = [
	{ id: 'p-home', title: 'Accueil', slug: '', isHomepage: true, status: 'published' },
	{ id: 'p-about', title: 'À propos', slug: 'a-propos', isHomepage: false, status: 'published' },
	{ id: 'p-works', title: 'Œuvres', slug: 'oeuvres', isHomepage: false, status: 'published' },
	{ id: 'p-contact', title: 'Contact', slug: 'contact', isHomepage: false, status: 'draft' },
	{ id: 'p-legal', title: 'Mentions légales', slug: 'mentions-legales', isHomepage: false, status: 'published' },
	{ id: 'p-part', title: 'Header', slug: '_part_header', isHomepage: false, status: 'published' }
];

describe('editor-page-switcher', () => {
	it('normalizes internal paths and ignores external URLs or anchors', () => {
		expect(normalizeInternalPath('/')).toBe('');
		expect(normalizeInternalPath('/oeuvres/')).toBe('oeuvres');
		expect(normalizeInternalPath('/a-propos?ref=1#bio')).toBe('a-propos');
		expect(normalizeInternalPath('https://example.com')).toBeNull();
		expect(normalizeInternalPath('mailto:test@example.com')).toBeNull();
		expect(normalizeInternalPath('#top')).toBeNull();
	});

	it('places primary menu pages first in menu order, deduplicated, and hides internal parts', () => {
		const groups = buildEditorPageGroups(PAGES, [
			{
				slug: 'footer',
				items: [{ id: 'f1', label: 'Mentions', url: '/mentions-legales' }]
			},
			{
				slug: 'primary',
				items: [
					{ id: 'm1', label: 'ACCUEIL', url: '/' },
					{ id: 'm2', label: 'L’artiste', url: '/a-propos' },
					{
						id: 'm3',
						label: 'Œuvres',
						url: '/oeuvres',
						children: [
							{ id: 'm3a', label: 'Contact', url: '/contact' },
							{ id: 'm3b', label: 'Externe', url: 'https://instagram.com/demo' }
						]
					},
					{ id: 'm4', label: 'Accueil bis', url: '/' }
				]
			}
		]);

		expect(groups.menuPages.map((p) => [p.id, p.menuLabel])).toEqual([
			['p-home', null],
			['p-about', 'L’artiste'],
			['p-works', null],
			['p-contact', null]
		]);
		expect(groups.otherPages.map((p) => p.id)).toEqual(['p-legal']);
	});

	it('falls back cleanly when no menu exists and puts homepage first', () => {
		const groups = buildEditorPageGroups(PAGES, []);
		expect(groups.menuPages).toEqual([]);
		expect(groups.otherPages[0].id).toBe('p-home');
		expect(groups.otherPages.map((p) => p.id)).not.toContain('p-part');
	});

	it('matches search queries ignoring accents and case', () => {
		expect(matchesEditorNavQuery({ title: 'À propos', slug: 'a-propos' }, 'a prop')).toBe(true);
		expect(matchesEditorNavQuery({ title: 'Œuvres', slug: 'oeuvres', menuLabel: 'Petites pièces' }, 'pieces')).toBe(true);
		expect(matchesEditorNavQuery({ title: 'Contact', slug: 'contact' }, 'mentions')).toBe(false);
	});
});
