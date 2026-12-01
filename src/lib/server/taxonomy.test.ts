import { describe, expect, it } from 'vitest';
import { listTerms, parseTermName, removeTerm, renameTerm } from './taxonomy';
import { memoryD1 } from '../../test/memory-d1';

function seed() {
	const db = memoryD1(['0001_init.sql']);
	const insert = db.raw.prepare('INSERT INTO posts (id, site_id, title, slug, category, tags, status) VALUES (?, ?, ?, ?, ?, ?, ?)');
	insert.run('p1', 's1', 'Un', 'un', 'Expositions', '["peinture","Corse"]', 'published');
	insert.run('p2', 's1', 'Deux', 'deux', 'Expositions', '["peinture"]', 'draft');
	insert.run('p3', 's1', 'Trois', 'trois', 'Artistes', '["Corse","sculpture"]', 'published');
	insert.run('p4', 's1', 'Quatre', 'quatre', '', '[]', 'published');
	insert.run('p5', 's2', 'Autre site', 'autre', 'Expositions', '["peinture"]', 'published');
	return db;
}

const tagsOf = (db: ReturnType<typeof seed>, id: string) =>
	JSON.parse((db.raw.prepare('SELECT tags FROM posts WHERE id = ?').get(id) as { tags: string }).tags);
const categoryOf = (db: ReturnType<typeof seed>, id: string) =>
	(db.raw.prepare('SELECT category FROM posts WHERE id = ?').get(id) as { category: string }).category;

describe('catégories et étiquettes', () => {
	it('comptent les articles du site, dont ceux en ligne', async () => {
		const db = seed();
		expect(await listTerms(db, 's1', 'category')).toEqual([
			{ name: 'Artistes', posts: 1, published: 1 },
			{ name: 'Expositions', posts: 2, published: 1 }
		]);
		expect(await listTerms(db, 's1', 'tag')).toEqual([
			{ name: 'Corse', posts: 2, published: 2 },
			{ name: 'peinture', posts: 2, published: 1 },
			{ name: 'sculpture', posts: 1, published: 1 }
		]);
	});

	it('renomment, et fusionnent vers un nom existant, sur ce site seulement', async () => {
		const db = seed();
		expect(await renameTerm(db, 's1', 'category', 'Expositions', 'Artistes')).toBe(2);
		expect(categoryOf(db, 'p1')).toBe('Artistes');
		expect(categoryOf(db, 'p5')).toBe('Expositions');

		expect(await renameTerm(db, 's1', 'tag', 'sculpture', '  Corse ')).toBe(1);
		expect(tagsOf(db, 'p3')).toEqual(['Corse']);
		expect(await renameTerm(db, 's1', 'tag', 'peinture', 'Peinture')).toBe(2);
		expect(tagsOf(db, 'p1')).toEqual(['Peinture', 'Corse']);
		expect(tagsOf(db, 'p5')).toEqual(['peinture']);
	});

	it('se retirent des articles sans les supprimer', async () => {
		const db = seed();
		expect(await removeTerm(db, 's1', 'category', 'Expositions')).toBe(2);
		expect(categoryOf(db, 'p2')).toBe('');
		expect(await removeTerm(db, 's1', 'tag', 'Corse')).toBe(2);
		expect(tagsOf(db, 'p1')).toEqual(['peinture']);
		expect((db.raw.prepare("SELECT COUNT(*) AS n FROM posts WHERE site_id = 's1'").get() as { n: number }).n).toBe(4);
	});

	it('refusent un nom vide, trop long ou avec une virgule', () => {
		expect(() => parseTermName('   ')).toThrow('vide');
		expect(() => parseTermName('x'.repeat(61))).toThrow('60');
		expect(() => parseTermName('a, b')).toThrow('virgule');
		expect(parseTermName('  Art   brut ')).toBe('Art brut');
	});
});
