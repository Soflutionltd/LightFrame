import { describe, expect, it } from 'vitest';
import { builtInCatalog, mergeCatalogWithBuiltIns, parseCatalog } from './catalog';
import { locales } from '#lib/i18n.js';
import { CATALOG, CATALOG_LOCALES } from '../../../updater/src/catalog';

const entry = {
	id: 'gallery',
	author: 'Lightframe',
	featured: true,
	recommended: false,
	name: { en: 'Art gallery', fr: 'Galerie d’art' },
	description: { en: 'Artworks.', fr: 'Œuvres.' }
};

describe('bibliothèque des extensions', () => {
	it('le service et l’administration ont les mêmes langues', () => {
		expect([...CATALOG_LOCALES].sort()).toEqual([...locales].sort());
	});

	it('lit le catalogue du service dans chaque langue', () => {
		for (const locale of locales) {
			const parsed = parseCatalog({ extensions: CATALOG }, locale);
			expect(parsed.map((ext) => ext.id)).toEqual(CATALOG.map((ext) => ext.id));
			expect(parsed[0].name).toBe(CATALOG[0].name[locale]);
		}
	});

	it('texte anglais quand la langue manque', () => {
		const [parsed] = parseCatalog({ extensions: [entry] }, 'de');
		expect(parsed.name).toBe('Art gallery');
		expect(parsed.description).toBe('Artworks.');
	});

	it('refuse une réponse mal formée', () => {
		expect(() => parseCatalog(null, 'fr')).toThrow();
		expect(() => parseCatalog({ extensions: 'gallery' }, 'fr')).toThrow();
		expect(() => parseCatalog({ extensions: [{ ...entry, id: '../x' }] }, 'fr')).toThrow();
		expect(() => parseCatalog({ extensions: [{ ...entry, featured: 'oui' }] }, 'fr')).toThrow();
		expect(() => parseCatalog({ extensions: [{ ...entry, name: { fr: 'Galerie' } }] }, 'de')).toThrow();
		expect(() => parseCatalog({ extensions: [entry, entry] }, 'fr')).toThrow();
	});

	it('construit un catalogue local pour les instances auto-hébergées et le fusionne sans doublon', () => {
		const local = builtInCatalog([
			{ id: 'gallery', name: 'Galerie d’art', description: 'Œuvres.' },
			{ id: 'appstats', name: 'Statistiques d’application', description: 'Usage mobile.' }
		]);
		expect(local).toHaveLength(2);
		expect(local[0]).toMatchObject({ id: 'gallery', author: 'Lightframe', featured: true, recommended: true });

		const remote = parseCatalog({ extensions: [entry] }, 'fr');
		const merged = mergeCatalogWithBuiltIns(remote, local);
		expect(merged.map((item) => item.id)).toEqual(['gallery', 'appstats']);
		// L'entrée distante prime quand l'identifiant est déjà présent.
		expect(merged[0].recommended).toBe(false);
	});

	it('parse les champs enrichis (catégorie, confiance, statut, manifestUrl satellite)', () => {
		const [parsed] = parseCatalog(
			{
				extensions: [
					{
						...entry,
						id: 'crm-partner',
						category: 'marketing',
						kind: 'satellite',
						trustTier: 'verified',
						status: 'available',
						manifestUrl: 'https://crm.example.com/.well-known/lightframe-extension.json',
						version: '1.2.0',
						permissions: ['events:subscribe'],
						ratingAvg: 4.8,
						ratingCount: 12,
						activeInstalls: 45,
						totalDownloads: 63
					}
				]
			},
			'fr'
		);
		expect(parsed).toMatchObject({
			id: 'crm-partner',
			category: 'marketing',
			kind: 'satellite',
			trustTier: 'verified',
			status: 'available',
			manifestUrl: 'https://crm.example.com/.well-known/lightframe-extension.json',
			version: '1.2.0',
			permissions: ['events:subscribe'],
			ratingAvg: 4.8,
			ratingCount: 12,
			activeInstalls: 45,
			totalDownloads: 63
		});
	});
});
