import { describe, expect, it } from 'vitest';
import { auditFacts, duplicatesBy, type SeoFacts } from './seo-audit';

const good: SeoFacts = {
	title: 'Marie Dupont, peintre — Galerie',
	description: 'Peintures à l’huile de Marie Dupont, exposées à la galerie depuis 2019, œuvres disponibles.',
	robots: '',
	ogImage: 'https://galerie.example/og.jpg',
	h1Count: 1,
	imageCount: 3,
	imagesWithoutAlt: [],
	words: 420
};

const level = (facts: SeoFacts, id: string) => auditFacts(facts).find((check) => check.id === id)?.level;

describe('auditFacts', () => {
	it('page complète : tout est au vert', () => {
		expect(auditFacts(good).every((check) => check.level === 'ok')).toBe(true);
	});

	it('repère les manques', () => {
		expect(level({ ...good, robots: 'noindex, nofollow' }, 'indexable')).toBe('error');
		expect(level({ ...good, title: '' }, 'title')).toBe('error');
		expect(level({ ...good, title: 'x'.repeat(61) }, 'title')).toBe('warning');
		expect(level({ ...good, description: '' }, 'description')).toBe('warning');
		expect(level({ ...good, h1Count: 0 }, 'h1')).toBe('warning');
		expect(level({ ...good, h1Count: 2 }, 'h1')).toBe('warning');
		expect(level({ ...good, imagesWithoutAlt: ['/a.jpg'] }, 'alt')).toBe('warning');
		expect(level({ ...good, ogImage: '' }, 'og-image')).toBe('warning');
		expect(level({ ...good, words: 40 }, 'content')).toBe('warning');
	});

	it('sans image, pas de ligne sur le texte alternatif', () => {
		expect(level({ ...good, imageCount: 0 }, 'alt')).toBeUndefined();
	});

	it('signale les doublons', () => {
		const checks = auditFacts(good, { sameTitleAs: ['/contact'] });
		expect(checks.find((check) => check.id === 'title-duplicate')?.label).toContain('/contact');
	});

	it('liste longue de doublons : trois pages nommées, le reste compté', () => {
		const label = auditFacts(good, { sameDescriptionAs: ['/a', '/b', '/c', '/d', '/e'] }).find(
			(check) => check.id === 'description-duplicate'
		)?.label;
		expect(label).toBe('Même description que : /a, /b, /c et 2 autres pages.');
	});
});

describe('duplicatesBy', () => {
	it('regroupe sans tenir compte de la casse, ignore les vides', () => {
		const pages = [
			{ path: '/a', title: 'Galerie' },
			{ path: '/b', title: 'galerie ' },
			{ path: '/c', title: 'Contact' },
			{ path: '/d', title: '' },
			{ path: '/e', title: '' }
		];
		const duplicates = duplicatesBy(pages, (page) => page.title, (page) => page.path);
		expect(duplicates.get(pages[0])).toEqual(['/b']);
		expect(duplicates.has(pages[2])).toBe(false);
		expect(duplicates.has(pages[3])).toBe(false);
	});
});
