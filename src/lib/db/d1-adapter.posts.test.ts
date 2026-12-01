import { describe, expect, it } from 'vitest';
import { createD1DatabaseAdapter } from './d1-adapter';
import { memoryD1 } from '../../test/memory-d1';

describe('date de publication des articles', () => {
	it('reste celle de la première mise en ligne quand l’article est réenregistré', async () => {
		const raw = memoryD1(['0001_init.sql', '0022_post_rich_content.sql', '0027_post_drafts.sql']);
		const db = createD1DatabaseAdapter(raw);
		const post = await db.createPost({ site_id: 's1', title: 'Vernissage', slug: 'vernissage', status: 'draft' });
		expect(post.published_at).toBeUndefined();

		const published = await db.updatePost(post.id, { status: 'published' });
		raw.raw.prepare('UPDATE posts SET published_at = ? WHERE id = ?').run('2026-01-15T10:00:00.000Z', post.id);

		const edited = await db.updatePost(post.id, { title: 'Vernissage de janvier', status: 'published' });
		expect(published.published_at).toBeTruthy();
		expect(edited.published_at).toBe('2026-01-15T10:00:00.000Z');
	});

	it('est renseignée quand l’article est créé directement en ligne', async () => {
		const db = createD1DatabaseAdapter(memoryD1(['0001_init.sql', '0022_post_rich_content.sql', '0027_post_drafts.sql']));
		const post = await db.createPost({ site_id: 's1', title: 'Nouvelle saison', slug: 'nouvelle-saison', status: 'published' });
		expect(post.published_at).toBeTruthy();
	});

	it('redirige l’ancienne adresse d’un article en ligne dont le slug change', async () => {
		const raw = memoryD1(['0001_init.sql', '0012_seo.sql', '0022_post_rich_content.sql', '0027_post_drafts.sql']);
		const db = createD1DatabaseAdapter(raw);
		const post = await db.createPost({ site_id: 's1', title: 'Vernissage', slug: 'vernissage', status: 'published' });
		await db.updatePost(post.id, { slug: 'vernissage-mars' });
		const draft = await db.createPost({ site_id: 's1', title: 'Projet', slug: 'projet', status: 'draft' });
		await db.updatePost(draft.id, { slug: 'projet-2' });

		const { results } = await raw.prepare('SELECT from_path, to_path FROM redirects WHERE site_id = ?').bind('s1').all();
		expect(results).toEqual([{ from_path: '/blog/vernissage', to_path: '/blog/vernissage-mars' }]);
	});
});

describe('corps structuré des articles', () => {
	const paragraph = (value: string) => ({ type: 'paragraph' as const, content: [{ type: 'text' as const, text: value }] });
	const doc = { type: 'doc' as const, content: [paragraph('Premier'), paragraph('Second')] };
	const open = () => createD1DatabaseAdapter(memoryD1(['0001_init.sql', '0022_post_rich_content.sql', '0027_post_drafts.sql']));

	it('garde le document et en tire le texte seul', async () => {
		const db = open();
		const post = await db.createPost({ site_id: 's1', title: 'A', slug: 'a', content_doc: doc, content: 'ignoré' });
		expect(post.content_doc).toEqual(doc);
		expect(post.content).toBe('Premier\n\nSecond');
	});

	it('retire le document quand le texte seul est réécrit sans lui (API, MCP)', async () => {
		const db = open();
		const post = await db.createPost({ site_id: 's1', title: 'A', slug: 'a', content_doc: doc });
		const rewritten = await db.updatePost(post.id, { content: 'Texte brut' });
		expect(rewritten.content).toBe('Texte brut');
		expect(rewritten.content_doc).toBeNull();
	});

	it('ne touche pas au corps quand seul le titre change', async () => {
		const db = open();
		const post = await db.createPost({ site_id: 's1', title: 'A', slug: 'a', content_doc: doc });
		const renamed = await db.updatePost(post.id, { title: 'B' });
		expect(renamed.content_doc).toEqual(doc);
		expect(renamed.content).toBe('Premier\n\nSecond');
	});

	it('rend un article d’avant l’éditeur riche sans document', async () => {
		const db = open();
		const post = await db.createPost({ site_id: 's1', title: 'A', slug: 'a', content: 'Ancien texte' });
		expect(post.content_doc).toBeNull();
	});
});
