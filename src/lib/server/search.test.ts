import { describe, expect, it } from 'vitest';
import { memoryD1 } from '../../test/memory-d1';
import { Linker } from './content-i18n/public';
import { searchSite, searchTerms, snippetOf } from './search';

const SETTINGS = { language: 'fr', timezone: 'Europe/Paris', dateStyle: 'long' } as const;

function seed() {
	const db = memoryD1(['0001_init.sql', '0003_page_publish_model.sql', '0022_post_rich_content.sql', '0024_content_translations.sql']);
	const page = db.raw.prepare(
		`INSERT INTO pages (id, site_id, title, slug, content, published_content, seo, is_homepage, status) VALUES (?, 's1', ?, ?, '{"blocks":[]}', ?, ?, ?, ?)`
	);
	const blocks = (text: string) => JSON.stringify({ blocks: [{ id: 't1', component: 'Text', props: { content: text }, styles: {} }] });
	page.run('home', 'Accueil', '', blocks('Bienvenue à la galerie, peintures contemporaines.'), '{}', 1, 'published');
	page.run('about', 'À propos', 'a-propos', blocks('<p>Notre équipe expose des peintres depuis vingt ans.</p>'), '{}', 0, 'published');
	page.run('hidden', 'Merci', 'merci', blocks('Peinture reçue, merci.'), '{"noindex":true}', 0, 'published');
	page.run('draft', 'Brouillon', 'brouillon', null, '{}', 0, 'draft');
	page.run('tpl', 'Gabarit', '_templates/post', blocks('Peinture du gabarit'), '{}', 0, 'published');
	const post = db.raw.prepare(
		`INSERT INTO posts (id, site_id, title, slug, content, excerpt, status, published_at, updated_at) VALUES (?, 's1', ?, ?, ?, ?, ?, ?, ?)`
	);
	post.run('p1', 'Vernissage d’été', 'vernissage', 'Une soirée autour de la peinture.', '', 'published', '2026-06-01T18:00:00.000Z', '2026-06-01T18:00:00.000Z');
	post.run('p2', 'Demain', 'demain', 'Peinture à venir.', '', 'published', new Date(Date.now() + 3600_000).toISOString(), '2026-06-01T18:00:00.000Z');
	post.run('p3', 'Notes', 'notes', 'Peinture en cours.', '', 'draft', null, '2026-06-01T18:00:00.000Z');
	return db;
}

const ctx = (db: ReturnType<typeof seed>) => ({ db, siteId: 's1', secondary: null, settings: SETTINGS });

describe('recherche sur le site', () => {
	it('découpe la saisie en mots de deux lettres, sans accents ni casse', () => {
		expect(searchTerms('  Été À la Galerie ! ')).toEqual(['ete', 'la', 'galerie']);
		expect(searchTerms('a')).toEqual([]);
	});

	it('trouve pages et articles en ligne, sans les pages masquées, gabarits, brouillons ni articles programmés', async () => {
		const { results } = await searchSite(ctx(seed()), 'peinture');
		expect(results.map((result) => result.url)).toEqual(['/', '/blog/vernissage']);
		expect(results[1]).toMatchObject({ kind: 'post', title: 'Vernissage d’été', dateLabel: '1 juin 2026' });
	});

	it('demande tous les mots, ignore les accents et place le titre en tête', async () => {
		const db = seed();
		expect((await searchSite(ctx(db), 'equipe peintres')).results.map((result) => result.url)).toEqual(['/a-propos']);
		expect((await searchSite(ctx(db), 'equipe soirée')).results).toEqual([]);
		const summer = await searchSite(ctx(db), 'ete');
		expect(summer.results[0].url).toBe('/blog/vernissage');
	});

	it('signale une saisie trop courte', async () => {
		expect(await searchSite(ctx(seed()), 'a')).toEqual({ query: 'a', tooShort: true, results: [] });
	});

	it('cherche dans la langue servie, adresses traduites', async () => {
		const db = seed();
		const write = db.raw.prepare(
			`INSERT INTO content_translations (site_id, owner_type, owner_id, lang, key, value, source_hash, origin, updated_at) VALUES ('s1', ?, ?, 'en', ?, ?, 'h', 'machine', '2026-06-01')`
		);
		write.run('page', 'about', 'f:title', 'About');
		write.run('page', 'about', 'b:t1.content', 'Our team has shown painters for twenty years.');
		write.run('post', 'p1', 'f:title', 'Summer opening');
		db.raw.prepare(`INSERT INTO translation_slugs (site_id, owner_type, owner_id, lang, slug, origin, updated_at) VALUES ('s1', 'page', 'about', 'en', 'about', 'machine', '2026-06-01')`).run();
		const linker = new Linker('en', true, new Map([['/a-propos', 'about']]), new Map([['about', 'about']]), new Map([['vernissage', 'p1']]), new Map());
		const english = { ...ctx(db), secondary: { lang: 'en', linker } };
		expect((await searchSite(english, 'painters')).results).toMatchObject([{ url: '/en/about', title: 'About' }]);
		expect((await searchSite(english, 'summer')).results).toMatchObject([{ url: '/en/blog/vernissage', title: 'Summer opening' }]);
		// Un texte sans traduction est cherché tel qu'il s'affiche, dans sa langue d'origine.
		expect((await searchSite(english, 'galerie')).results.map((result) => result.url)).toEqual(['/en']);
	});

	it('extrait le passage autour du mot, sans balises', () => {
		const text = `<p>${'Lorem ipsum dolor sit amet. '.repeat(12)}La <strong>Peinture</strong> contemporaine.</p>`;
		const snippet = snippetOf(text, ['peinture']);
		expect(snippet.startsWith('…')).toBe(true);
		expect(snippet).toContain('La Peinture contemporaine.');
		expect(snippet).not.toContain('<');
	});
});
