import { describe, expect, it } from 'vitest';
import { pageMetaDescription, pageMetaTitle } from './seo-meta';

const site = { name: 'Galerie', seo_defaults: { title: 'Galerie, art contemporain', description: 'Défaut' } };

describe('pageMetaTitle', () => {
	it('titre SEO, sinon titre de la page suivi du site', () => {
		expect(pageMetaTitle(site, { title: 'Contact', is_homepage: false, seo: { title: 'Nous écrire' } })).toBe(
			'Nous écrire'
		);
		expect(pageMetaTitle(site, { title: 'Contact', is_homepage: false, seo: { title: '  ' } })).toBe(
			'Contact — Galerie'
		);
		expect(pageMetaTitle(site, { title: 'Accueil', is_homepage: true, seo: {} })).toBe('Galerie, art contemporain');
	});

	it('une description vidée reprend celle du site', () => {
		expect(pageMetaDescription(site, { title: 'x', is_homepage: false, seo: { description: '' } })).toBe('Défaut');
	});
});
