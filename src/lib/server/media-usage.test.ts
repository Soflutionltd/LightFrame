/**
 * Usages des fichiers de la médiathèque, sur un vrai SQLite portant toutes les migrations.
 */
import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { memoryD1 } from '../../test/memory-d1';
import { MAX_USES_PER_FILE, mediaUsage } from './media-usage.js';

function seed() {
	const db = memoryD1(readdirSync('migrations').filter((file) => file.endsWith('.sql')).sort());
	const run = (sql: string, ...values: Array<string | number | null>) => db.raw.prepare(sql).run(...values);
	run(`INSERT INTO sites (id, user_id, name, slug, favicon_url, extensions) VALUES ('s1', 'u1', 'Galerie Exemple', 'galerie', '/r2/s1/logo.png', '["gallery"]')`);
	run(`INSERT INTO sites (id, user_id, name, slug) VALUES ('s2', 'u2', 'Autre', 'autre')`);
	run(`INSERT INTO pages (id, site_id, title, slug, content, published_content) VALUES ('p1', 's1', 'Accueil', 'accueil', ?, ?)`,
		JSON.stringify({ blocks: [{ component: 'Image', props: { src: '/r2/s1/brouillon.webp' } }] }),
		JSON.stringify({ blocks: [{ component: 'Image', props: { src: '/r2/s1/en-ligne.webp' } }, { component: 'Image', props: { src: '/r2/s1/en-ligne.webp' } }] })
	);
	run(`INSERT INTO pages (id, site_id, title, slug, content) VALUES ('p2', 's2', 'Ailleurs', 'ailleurs', ?)`, JSON.stringify({ src: '/r2/s1/brouillon.webp' }));
	run(`INSERT INTO posts (id, site_id, title, slug, featured_image) VALUES ('a1', 's1', 'Vernissage', 'vernissage', 'https://cdn.example/r2/s1/en-ligne-w400-ab12cd34.avif')`);
	run(`INSERT INTO artworks (id, site_id, title, featured_image) VALUES ('o1', 's1', 'Sans titre', '/r2/s1/brouillon.webp')`);
	run(`INSERT INTO menus (id, site_id, name, slug, items) VALUES ('mn1', 's1', 'Pied de page', 'footer', ?)`, JSON.stringify([{ label: 'Catalogue', url: '/r2/s1/catalogue.pdf' }]));
	return db;
}

const FILES = [
	{ id: 'm-brouillon', filename: 's1/brouillon.webp' },
	{ id: 'm-en-ligne', filename: 's1/en-ligne.webp', variants: [{ url: '/r2/s1/en-ligne-w400-ab12cd34.avif' }] },
	{ id: 'm-logo', filename: 's1/logo.png' },
	{ id: 'm-catalogue', filename: 's1/catalogue.pdf' },
	{ id: 'm-libre', filename: 's1/jamais-cite.webp' },
	{ id: 'm-intrus', filename: 's2/brouillon.webp' }
];

describe('usages des fichiers', () => {
	it('relève le brouillon, la version en ligne, les tailles réduites et les réglages du site', async () => {
		const usage = await mediaUsage(seed(), 's1', FILES);
		expect(usage['m-brouillon']).toEqual([
			{ kind: 'page', title: 'Accueil' },
			{ kind: 'artwork', title: 'Sans titre' }
		]);
		expect(usage['m-en-ligne']).toEqual([
			{ kind: 'page', title: 'Accueil' },
			{ kind: 'post', title: 'Vernissage' }
		]);
		expect(usage['m-logo']).toEqual([{ kind: 'site', title: 'Galerie Exemple' }]);
		expect(usage['m-catalogue']).toEqual([{ kind: 'menu', title: 'Pied de page' }]);
	});

	it('ne dit rien d’un fichier cité nulle part, ni d’un fichier d’un autre site', async () => {
		const usage = await mediaUsage(seed(), 's1', FILES);
		expect(usage['m-libre']).toBeUndefined();
		expect(usage['m-intrus']).toBeUndefined();
		expect(await mediaUsage(seed(), 's1', [])).toEqual({});
	});

	it('retrouve un fichier rangé dans le dossier d’un autre site, repris tel quel', async () => {
		const db = seed();
		db.raw.prepare(`INSERT INTO artworks (id, site_id, title, featured_image) VALUES ('o2', 's1', 'Reprise', '/r2/ancien-site/toile.webp')`).run();
		expect((await mediaUsage(db, 's1', [{ id: 'm-repris', filename: 'ancien-site/toile.webp' }]))['m-repris']).toEqual([{ kind: 'artwork', title: 'Reprise' }]);
	});

	it('plafonne la liste des usages d’un fichier', async () => {
		const db = seed();
		for (let index = 0; index < MAX_USES_PER_FILE + 5; index++) {
			db.raw.prepare(`INSERT INTO artworks (id, site_id, title, featured_image) VALUES (?, 's1', ?, '/r2/s1/logo.png')`).run(`x${index}`, `Œuvre ${index}`);
		}
		expect((await mediaUsage(db, 's1', FILES))['m-logo']).toHaveLength(MAX_USES_PER_FILE);
	});
});
