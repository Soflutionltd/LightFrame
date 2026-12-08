import { describe, expect, it } from 'vitest';
import { createD1DatabaseAdapter } from '#lib/db/d1-adapter.js';
import { memoryD1 } from '../../test/memory-d1.js';
import { loadPageCollections } from './collections.js';
import type { Block } from '#lib/types/widget.js';

function makeDb() {
	const raw = memoryD1([
		'0001_init.sql',
		'0007_site_settings_drafts.sql',
		'0013_site_extensions.sql',
		'0017_site_settings.sql',
		'0044_linked_screens.sql',
		'0045_extension_sidebar.sql',
		'0057_collection_sidebar.sql'
	]);
	raw.raw.prepare(`INSERT INTO sites (id, user_id, name, slug) VALUES ('s1', 'u1', 'Demo', 'demo')`).run();
	return createD1DatabaseAdapter(raw);
}

const gridBlock = (slug: string): Block => ({
	id: `b-${slug}`,
	component: 'CollectionGrid',
	props: { collectionSlug: slug },
	styles: {}
});

describe('loadPageCollections', () => {
	it('returns empty map without querying when page has no bound CollectionGrid', async () => {
		const db = makeDb();
		const res = await loadPageCollections(db, 's1', [{ id: 'h1', component: 'Heading', props: { text: 'Hi' }, styles: {} }], false);
		expect(res).toEqual({});
	});

	it('loads only published items in public mode and includes drafts in preview mode', async () => {
		const db = makeDb();
		const col = await db.createCollection(
			's1',
			'Équipe',
			'team',
			[
				{ key: 'name', label: 'Nom', type: 'text' },
				{ key: 'role', label: 'Poste', type: 'text' }
			],
			{ in_sidebar: true }
		);
		expect(col.in_sidebar).toBe(true);

		await db.createCollectionItem(col.id, { name: 'Claire', role: 'Design' }, 'published');
		await db.createCollectionItem(col.id, { name: 'Brouillon', role: 'Secret' }, 'draft');

		const live = await loadPageCollections(db, 's1', [gridBlock('team')], false);
		expect(live.team?.items).toEqual([{ name: 'Claire', role: 'Design' }]);

		const preview = await loadPageCollections(db, 's1', [gridBlock('team')], true);
		expect(preview.team?.items).toHaveLength(2);
	});
});
