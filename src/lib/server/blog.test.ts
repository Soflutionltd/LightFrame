import { describe, expect, it } from 'vitest';
import { getPublishedPost, listPublishedPosts, publishedPostEntries } from './blog';
import { memoryD1 } from '../../test/memory-d1';

const SETTINGS = { language: 'fr', timezone: 'Europe/Paris', dateStyle: 'long' } as const;

function seed() {
	const db = memoryD1(['0001_init.sql', '0022_post_rich_content.sql', '0027_post_drafts.sql']);
	const insert = db.raw.prepare(
		`INSERT INTO posts (id, site_id, title, slug, content, excerpt, tags, status, published_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
	);
	insert.run('p1', 's1', 'Ancien', 'ancien', 'Texte ancien', '', '["peinture"]', 'published', '2026-01-10T09:00:00.000Z', '2026-05-01T09:00:00.000Z');
	insert.run('p2', 's1', 'Récent', 'recent', 'Texte récent', 'Chapô', '[]', 'published', '2026-03-10T09:00:00.000Z', '2026-03-10T09:00:00.000Z');
	insert.run('p3', 's1', 'Brouillon', 'brouillon', '', '', '[]', 'draft', null, '2026-06-01T09:00:00.000Z');
	insert.run('p4', 's2', 'Autre site', 'autre', '', '', '[]', 'published', '2026-06-01T09:00:00.000Z', '2026-06-01T09:00:00.000Z');
	return db;
}

describe('articles publiés', () => {
	it('liste les articles en ligne du site, du plus récemment publié au plus ancien', async () => {
		const { posts, total } = await listPublishedPosts(seed(), 's1', SETTINGS, { limit: 10, offset: 0 });
		expect(total).toBe(2);
		expect(posts.map((post) => post.slug)).toEqual(['recent', 'ancien']);
		expect(posts[0]).toMatchObject({ url: '/blog/recent', summary: 'Chapô', dateLabel: '10 mars 2026' });
		expect(posts[1]).toMatchObject({ summary: 'Texte ancien', tags: ['peinture'], dateIso: '2026-01-10T09:00:00.000Z' });
	});

	it('pagine sans changer le total', async () => {
		const { posts, total } = await listPublishedPosts(seed(), 's1', SETTINGS, { limit: 1, offset: 1 });
		expect(total).toBe(2);
		expect(posts.map((post) => post.slug)).toEqual(['ancien']);
	});

	it('ne sert un brouillon qu’en aperçu', async () => {
		const db = seed();
		expect(await getPublishedPost(db, 's1', 'brouillon', SETTINGS, false)).toBeNull();
		expect((await getPublishedPost(db, 's1', 'brouillon', SETTINGS, true))?.title).toBe('Brouillon');
		expect(await getPublishedPost(db, 's1', 'autre', SETTINGS, true)).toBeNull();
		expect((await getPublishedPost(db, 's1', 'recent', SETTINGS, false))?.content).toBe('Texte récent');
	});

	it('rend le corps structuré d’un article, et null pour un article en texte brut', async () => {
		const db = seed();
		const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Riche' }] }] };
		db.raw.prepare('UPDATE posts SET content_doc = ? WHERE id = ?').run(JSON.stringify(doc), 'p2');
		expect((await getPublishedPost(db, 's1', 'recent', SETTINGS, false))?.contentDoc).toEqual(doc);
		expect((await getPublishedPost(db, 's1', 'ancien', SETTINGS, false))?.contentDoc).toBeNull();
	});

	it('donne au plan du site les seuls articles en ligne', async () => {
		expect((await publishedPostEntries(seed(), 's1')).map((entry) => entry.slug)).toEqual(['recent', 'ancien']);
	});

	it('garde un article programmé hors du site jusqu’à sa date', async () => {
		const db = seed();
		const future = new Date(Date.now() + 3600_000).toISOString();
		db.raw
			.prepare(`INSERT INTO posts (id, site_id, title, slug, status, published_at, updated_at) VALUES ('p5', 's1', 'Demain', 'demain', 'published', ?, ?)`)
			.run(future, future);
		expect((await listPublishedPosts(db, 's1', SETTINGS, { limit: 10, offset: 0 })).total).toBe(2);
		expect(await getPublishedPost(db, 's1', 'demain', SETTINGS, false)).toBeNull();
		expect((await getPublishedPost(db, 's1', 'demain', SETTINGS, true))?.title).toBe('Demain');
		expect((await publishedPostEntries(db, 's1')).map((entry) => entry.slug)).not.toContain('demain');
		db.raw.prepare('UPDATE posts SET published_at = ? WHERE id = ?').run(new Date(Date.now() - 1000).toISOString(), 'p5');
		expect((await getPublishedPost(db, 's1', 'demain', SETTINGS, false))?.title).toBe('Demain');
	});
});
