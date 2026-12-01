import { describe, expect, it } from 'vitest';
import type { DatabaseAdapter, PublicArtworkDetail } from '#lib/db/types.js';
import type { Page, Site } from '#lib/types/index.js';
import { buildJsonLd } from '#lib/utils/json-ld.js';
import { artworkStructuredData, pageStructuredData } from './structured-data';

const ORIGIN = 'https://galerie.example';
const site = { id: 's1', name: 'Galerie', seo_defaults: {}, favicon_url: undefined } as unknown as Site;

function page(slug: string, title: string, extra: Partial<Page> = {}): Page {
	return { id: slug, site_id: 's1', slug, title, status: 'published', is_homepage: false, seo: {}, ...extra } as Page;
}

const pages = [
	page('artistes', 'Artistes'),
	page('artistes/marie-dupont', 'Marie Dupont', { seo: { schema_type: 'person', description: 'Peintre.' } })
];

const db = {
	getPageBySlug: async (_siteId: string, slug: string) => pages.find((p) => p.slug === slug) ?? null,
	getPages: async () => pages
} as unknown as DatabaseAdapter;

const artwork: PublicArtworkDetail = {
	id: 'a1',
	slug: 'nuit-bleue',
	title: 'Nuit bleue',
	artist: 'marie dupont',
	year: '2024',
	medium: 'Huile sur toile',
	dimensions: '100 × 80 cm',
	image: '/r2/nuit.jpg',
	status: 'published',
	price: 4200,
	currency: 'EUR',
	description: ''
};

describe('pageStructuredData', () => {
	it('fil d’Ariane par les parents publiés et profil de la personne', async () => {
		const nodes = await pageStructuredData(db, site, pages[1], ORIGIN);
		const crumbs = nodes[0].itemListElement as Array<{ name: string; item: string }>;
		expect(crumbs.map((c) => c.name)).toEqual(['Galerie', 'Artistes', 'Marie Dupont']);
		expect(nodes[1]).toMatchObject({ '@type': 'Person', name: 'Marie Dupont', description: 'Peintre.' });
	});
});

describe('artworkStructuredData', () => {
	it('œuvre liée au profil de l’artiste, prix déclaré seulement en vente', async () => {
		const [node] = await artworkStructuredData(db, site, artwork, ORIGIN);
		expect(node).toMatchObject({
			'@type': 'VisualArtwork',
			image: `${ORIGIN}/r2/nuit.jpg`,
			dateCreated: '2024',
			creator: { '@id': `${ORIGIN}/artistes/marie-dupont#person` },
			offers: { price: 4200, priceCurrency: 'EUR' }
		});
		const [sold] = await artworkStructuredData(db, site, { ...artwork, status: 'sold' }, ORIGIN);
		expect(sold.offers).toBeUndefined();
	});
});

describe('buildJsonLd', () => {
	it('page de profil : ProfilePage reliée à la personne et au fil d’Ariane', () => {
		const url = `${ORIGIN}/artistes/marie-dupont`;
		const graph = buildJsonLd({
			site,
			origin: ORIGIN,
			isHomepage: false,
			title: 'Marie Dupont',
			description: '',
			url,
			schemaType: 'person',
			extra: [{ '@type': 'BreadcrumbList', '@id': `${url}#breadcrumb` }]
		})['@graph'] as Array<Record<string, unknown>>;
		expect(graph[0]).toMatchObject({
			'@type': 'ProfilePage',
			mainEntity: { '@id': `${url}#person` },
			breadcrumb: { '@id': `${url}#breadcrumb` }
		});
	});
});
