import { describe, expect, it } from 'vitest';
import { createD1DatabaseAdapter } from './d1-adapter';
import { memoryD1 } from '../../test/memory-d1';

const MIGRATIONS = [
	'0001_init.sql',
	'0003_page_publish_model.sql',
	'0012_seo.sql',
	'0021_page_revisions.sql',
	'0025_scheduled_publish.sql',
	'0034_page_changes.sql',
	'0038_page_comments.sql',
	'0049_page_parent.sql'
];

describe('getPageSummaries', () => {
	it('retourne les métadonnées des pages sans charger content ni published_content', async () => {
		const raw = memoryD1(MIGRATIONS);
		const db = createD1DatabaseAdapter(raw);

		const created = await db.createPage({
			site_id: 'site-1',
			title: 'Accueil',
			slug: '',
			is_homepage: true,
			status: 'published',
			content: {
				blocks: [
					{
						id: 'hero-1',
						component: 'hero',
						props: { title: 'Grand contenu lourd'.repeat(50) },
						styles: {}
					}
				]
			}
		});

		const summaries = await db.getPageSummaries('site-1');
		expect(summaries).toHaveLength(1);
		expect(summaries[0]).toMatchObject({
			id: created.id,
			site_id: 'site-1',
			title: 'Accueil',
			slug: '',
			is_homepage: true,
			status: 'published',
			parent_id: null
		});
		expect('content' in summaries[0]).toBe(false);
		expect('published_content' in summaries[0]).toBe(false);
	});
});
