import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createD1DatabaseAdapter } from './d1-adapter';
import { memoryD1 } from '../../test/memory-d1';
import { PageTreeError } from '#lib/utils/page-tree.js';

const MIGRATIONS = ['0001_init.sql', '0003_page_publish_model.sql', '0012_seo.sql', '0021_page_revisions.sql', '0025_scheduled_publish.sql', '0034_page_changes.sql', '0038_page_comments.sql', '0049_page_parent.sql'];
const SITE = 'site-1';

function open() {
	const raw = memoryD1(MIGRATIONS);
	return { raw, db: createD1DatabaseAdapter(raw) };
}

const blank = { content: { blocks: [] } };

describe('pages rangées sous d’autres pages', () => {
	it('une sous-page prend l’adresse de son parent', async () => {
		const { db } = open();
		const parent = await db.createPage({ site_id: SITE, title: 'Hébergement', slug: 'hebergement', ...blank });
		const child = await db.createPage({ site_id: SITE, title: 'Chambre double', slug: 'chambre-double', parent_id: parent.id, ...blank });
		expect(child.slug).toBe('hebergement/chambre-double');
		expect(child.parent_id).toBe(parent.id);
	});

	it('renommer le parent déplace ses sous-pages, avec une redirection pour celles en ligne', async () => {
		const { db, raw } = open();
		const parent = await db.createPage({ site_id: SITE, title: 'Hébergement', slug: 'hebergement', status: 'published', ...blank });
		const child = await db.createPage({ site_id: SITE, title: 'Suite', slug: 'suite', parent_id: parent.id, status: 'published', ...blank });
		const grandchild = await db.createPage({ site_id: SITE, title: 'Vue mer', slug: 'vue-mer', parent_id: child.id, ...blank });

		await db.updatePage(parent.id, { slug: 'chambres' });

		expect((await db.getPage(child.id))?.slug).toBe('chambres/suite');
		expect((await db.getPage(grandchild.id))?.slug).toBe('chambres/suite/vue-mer');
		const redirects = raw.raw.prepare('SELECT from_path, to_path FROM redirects ORDER BY from_path').all();
		expect(redirects).toEqual([
			{ from_path: '/hebergement', to_path: '/chambres' },
			{ from_path: '/hebergement/suite', to_path: '/chambres/suite' }
		]);
	});

	it('changer de parent, puis revenir à la racine, garde le dernier segment', async () => {
		const { db } = open();
		const a = await db.createPage({ site_id: SITE, title: 'A', slug: 'a', ...blank });
		const b = await db.createPage({ site_id: SITE, title: 'B', slug: 'b', ...blank });
		const page = await db.createPage({ site_id: SITE, title: 'P', slug: 'p', parent_id: a.id, ...blank });

		expect((await db.updatePage(page.id, { parent_id: b.id })).slug).toBe('b/p');
		const back = await db.updatePage(page.id, { parent_id: null });
		expect(back.slug).toBe('p');
		expect(back.parent_id).toBeNull();
	});

	it('une adresse modifiée garde le début imposé par le parent', async () => {
		const { db } = open();
		const parent = await db.createPage({ site_id: SITE, title: 'Hébergement', slug: 'hebergement', ...blank });
		const child = await db.createPage({ site_id: SITE, title: 'Suite', slug: 'suite', parent_id: parent.id, ...blank });
		expect((await db.updatePage(child.id, { slug: 'autre/suite-royale' })).slug).toBe('hebergement/suite-royale');
	});

	it('refuse une boucle, la page d’accueil et une adresse déjà prise', async () => {
		const { db } = open();
		const home = await db.createPage({ site_id: SITE, title: 'Accueil', slug: '', is_homepage: true, ...blank });
		const a = await db.createPage({ site_id: SITE, title: 'A', slug: 'a', ...blank });
		const b = await db.createPage({ site_id: SITE, title: 'B', slug: 'b', parent_id: a.id, ...blank });
		await db.createPage({ site_id: SITE, title: 'Doublon', slug: 'b', ...blank });

		await expect(db.updatePage(a.id, { parent_id: b.id })).rejects.toMatchObject({ reason: 'parent_cycle' });
		await expect(db.updatePage(a.id, { parent_id: a.id })).rejects.toMatchObject({ reason: 'parent_self' });
		await expect(db.updatePage(a.id, { parent_id: home.id })).rejects.toMatchObject({ reason: 'parent_homepage' });
		await expect(db.updatePage(home.id, { parent_id: a.id })).rejects.toMatchObject({ reason: 'homepage_child' });
		// b remonterait à la racine en « b », déjà pris : rien n'est écrit.
		await expect(db.updatePage(b.id, { parent_id: null })).rejects.toBeInstanceOf(PageTreeError);
		expect((await db.getPage(b.id))?.slug).toBe('a/b');
	});

	it('supprimer une page fait remonter ses sous-pages d’un niveau', async () => {
		const { db } = open();
		const a = await db.createPage({ site_id: SITE, title: 'A', slug: 'a', ...blank });
		const b = await db.createPage({ site_id: SITE, title: 'B', slug: 'b', parent_id: a.id, ...blank });
		const c = await db.createPage({ site_id: SITE, title: 'C', slug: 'c', parent_id: b.id, ...blank });

		await db.deletePage(b.id);

		const moved = await db.getPage(c.id);
		expect(moved?.parent_id).toBe(a.id);
		expect(moved?.slug).toBe('a/c');
	});

	it('refuse une suppression dont une sous-page tomberait sur une adresse prise, sans rien écrire', async () => {
		const { db } = open();
		const a = await db.createPage({ site_id: SITE, title: 'A', slug: 'a', ...blank });
		const x = await db.createPage({ site_id: SITE, title: 'X', slug: 'x', parent_id: a.id, ...blank });
		const y = await db.createPage({ site_id: SITE, title: 'Y', slug: 'y', parent_id: a.id, ...blank });
		await db.createPage({ site_id: SITE, title: 'Y racine', slug: 'y', ...blank });

		await expect(db.deletePage(a.id)).rejects.toMatchObject({ reason: 'slug_taken', slug: 'y' });
		expect((await db.getPage(a.id))?.slug).toBe('a');
		expect((await db.getPage(x.id))?.slug).toBe('a/x');
		expect((await db.getPage(y.id))?.slug).toBe('a/y');
	});

	it('une sous-page peut reprendre l’adresse de la page supprimée', async () => {
		const { db } = open();
		const a = await db.createPage({ site_id: SITE, title: 'A', slug: 'a', ...blank });
		const child = await db.createPage({ site_id: SITE, title: 'A bis', slug: 'a', parent_id: a.id, ...blank });
		await db.deletePage(a.id);
		const moved = await db.getPage(child.id);
		expect(moved?.slug).toBe('a');
		expect(moved?.parent_id).toBeNull();
	});

	it('la copie d’une sous-page reste sous le même parent', async () => {
		const { db } = open();
		const a = await db.createPage({ site_id: SITE, title: 'A', slug: 'a', ...blank });
		const b = await db.createPage({ site_id: SITE, title: 'B', slug: 'b', parent_id: a.id, ...blank });
		const copy = await db.duplicatePage(b.id);
		expect(copy.parent_id).toBe(a.id);
		expect(copy.slug).toMatch(/^a\/b-copie-/);
	});
});

describe('migration 0049 : parent déduit des adresses existantes', () => {
	it('range occasions/noel sous occasions, et laisse le reste à la racine', () => {
		const raw = memoryD1(MIGRATIONS.slice(0, -1));
		const insert = raw.raw.prepare("INSERT INTO pages (id, site_id, title, slug, is_homepage) VALUES (?, ?, ?, ?, ?)");
		insert.run('home', SITE, 'Accueil', '', 1);
		insert.run('occ', SITE, 'Occasions', 'occasions', 0);
		insert.run('noel', SITE, 'Noël', 'occasions/noel', 0);
		insert.run('deep', SITE, 'Profond', 'occasions/noel/idees', 0);
		insert.run('orphan', SITE, 'Orpheline', 'inconnu/page', 0);
		insert.run('other', 'site-2', 'Autre site', 'occasions/noel', 0);
		raw.raw.exec(readFileSync('migrations/0049_page_parent.sql', 'utf8'));

		const parents = Object.fromEntries(
			(raw.raw.prepare('SELECT id, parent_id FROM pages').all() as Array<{ id: string; parent_id: string | null }>).map((row) => [row.id, row.parent_id])
		);
		expect(parents).toEqual({ home: null, occ: null, noel: 'occ', deep: 'noel', orphan: null, other: null });
	});
});
