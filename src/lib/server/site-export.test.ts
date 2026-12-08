import { describe, expect, it } from 'vitest';
import { buildSiteExport, countExportSections, exportFilename } from './site-export';
import { memoryD1 } from '../../test/memory-d1';

function seed() {
	const db = memoryD1([
		'0001_init.sql',
		'0005_artworks_slug_inquiries.sql',
		'0007_site_settings_drafts.sql',
		'0012_seo.sql',
		'0013_site_extensions.sql',
		'0017_site_settings.sql',
		'0039_media_variants.sql',
		'0042_media_folders.sql',
		'0044_linked_screens.sql',
		'0045_extension_sidebar.sql'
	]);
	const run = (sql: string, ...values: (string | number | null)[]) => db.raw.prepare(sql).run(...values);
	run(`INSERT INTO sites (id, user_id, name, slug, settings) VALUES ('s1', 'u1', 'Galerie Exemple', 'galerie-exemple', '{"language":"fr"}')`);
	run(`INSERT INTO sites (id, user_id, name, slug) VALUES ('s2', 'u2', 'Autre', 'autre')`);
	run(
		`UPDATE sites SET extensions = '["gallery","shop"]', sidebar_hidden_extensions = '["shop"]',
			linked_screens = '[{"label":"Catalogue","path":"/admin/catalogue"},{"label":"Stocks","path":"/admin/stocks","sidebar":false}]'
		WHERE id = 's1'`
	);
	run(`INSERT INTO pages (id, site_id, title, slug, content, is_homepage, status) VALUES ('pg1', 's1', 'Accueil', 'accueil', '{"blocks":[{"type":"Hero"}]}', 1, 'published')`);
	run(`INSERT INTO pages (id, site_id, title, slug) VALUES ('pg2', 's2', 'Autre', 'autre')`);
	run(`INSERT INTO posts (id, site_id, title, slug, tags, status) VALUES ('p1', 's1', 'Vernissage', 'vernissage', '["peinture"]', 'published')`);
	run(`INSERT INTO collections (id, site_id, name, slug) VALUES ('c1', 's1', 'Artistes', 'artistes')`);
	run(`INSERT INTO collection_items (id, collection_id, data) VALUES ('i1', 'c1', '{"nom":"Ange"}')`);
	run(`INSERT INTO collection_items (id, collection_id, data) VALUES ('i2', 'c1', 'pas du json')`);
	run(`INSERT INTO inquiries (id, site_id, name, email, message) VALUES ('q1', 's1', 'Visiteur', 'visiteur@example.com', 'Bonjour')`);
	run(`INSERT INTO site_seo (site_id, indexnow_key) VALUES ('s1', 'cle-secrete')`);
	return db;
}

describe('export du site', () => {
	it('contient le contenu du site seul, colonnes JSON lues', async () => {
		const exported = await buildSiteExport(seed(), 's1', new Date('2026-10-30T12:00:00Z'));
		expect(exported.format).toBe('lightframe-site');
		expect(exported.site).toMatchObject({ name: 'Galerie Exemple', settings: { language: 'fr' }, is_published: false });
		expect(exported.site.linked_screens).toEqual([
			{ label: 'Catalogue', path: '/admin/catalogue' },
			{ label: 'Stocks', path: '/admin/stocks', sidebar: false }
		]);
		expect(exported.site.sidebar_hidden_extensions).toEqual(['shop']);
		expect(exported.pages).toHaveLength(1);
		expect(exported.pages[0]).toMatchObject({ content: { blocks: [{ type: 'Hero' }] }, is_homepage: true });
		expect(exported.posts[0]).toMatchObject({ slug: 'vernissage', tags: ['peinture'] });
		expect(exported.collections[0].items).toEqual([
			expect.objectContaining({ id: 'i1', data: { nom: 'Ange' } }),
			expect.objectContaining({ id: 'i2', data: 'pas du json' })
		]);
	});

	it('laisse de côté les données des visiteurs et les clés', async () => {
		const text = JSON.stringify(await buildSiteExport(seed(), 's1', new Date()));
		expect(text).not.toContain('visiteur@example.com');
		expect(text).not.toContain('cle-secrete');
		expect(text).not.toContain('"user_id"');
	});

	it('compte chaque partie et nomme le fichier', async () => {
		expect(await countExportSections(seed(), 's1')).toEqual({
			pages: 1,
			posts: 1,
			artworks: 0,
			collections: 1,
			menus: 0,
			media: 0,
			redirects: 0
		});
		expect(exportFilename('galerie-exemple', new Date('2026-10-30T12:00:00Z'))).toBe('lightframe-galerie-exemple-2026-10-30.json');
	});

	it('refuse un site inconnu', async () => {
		await expect(buildSiteExport(seed(), 'absent', new Date())).rejects.toThrow('introuvable');
	});
});
