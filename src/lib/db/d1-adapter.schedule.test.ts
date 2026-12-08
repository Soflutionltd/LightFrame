import { describe, expect, it } from 'vitest';
import { createD1DatabaseAdapter } from './d1-adapter';
import { memoryD1 } from '../../test/memory-d1';

const MIGRATIONS = ['0001_init.sql', '0003_page_publish_model.sql', '0012_seo.sql', '0021_page_revisions.sql', '0022_post_rich_content.sql', '0025_scheduled_publish.sql', '0027_post_drafts.sql', '0049_page_parent.sql'];

describe('programmation dans la base', () => {
	it('dépublier une page lève sa programmation', async () => {
		const raw = memoryD1(MIGRATIONS);
		const db = createD1DatabaseAdapter(raw);
		const page = await db.createPage({ site_id: 's1', title: 'P', slug: 'p', content: { blocks: [] }, status: 'draft' });
		raw.raw.prepare('UPDATE pages SET publish_at = ?, publish_by = ? WHERE id = ?').run('2099-01-01T00:00:00.000Z', 'ana', page.id);
		expect((await db.getPage(page.id))?.publish_at).toBe('2099-01-01T00:00:00.000Z');
		await db.unpublishPage(page.id);
		expect((await db.getPage(page.id))?.publish_at).toBeNull();
	});

	it('publier une page lève sa programmation', async () => {
		const raw = memoryD1(MIGRATIONS);
		const db = createD1DatabaseAdapter(raw);
		const page = await db.createPage({ site_id: 's1', title: 'P', slug: 'p', content: { blocks: [] }, status: 'draft' });
		raw.raw.prepare('UPDATE pages SET publish_at = ? WHERE id = ?').run('2099-01-01T00:00:00.000Z', page.id);
		expect((await db.publishPage(page.id)).publish_at).toBeNull();
	});

	it('une date d’article vidée redevient celle de la mise en ligne', async () => {
		const db = createD1DatabaseAdapter(memoryD1(MIGRATIONS));
		const post = await db.createPost({ site_id: 's1', title: 'A', slug: 'a', status: 'published', published_at: '2099-01-01T00:00:00.000Z' });
		expect(post.published_at).toBe('2099-01-01T00:00:00.000Z');
		const reset = await db.updatePost(post.id, { published_at: null });
		expect(Date.parse(reset.published_at ?? '')).toBeLessThanOrEqual(Date.now());
		const draft = await db.createPost({ site_id: 's1', title: 'B', slug: 'b', status: 'draft', published_at: '2099-01-01T00:00:00.000Z' });
		expect((await db.updatePost(draft.id, { published_at: null })).published_at).toBeUndefined();
	});
});
