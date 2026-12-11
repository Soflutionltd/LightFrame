import { describe, expect, it } from 'vitest';
import { createD1DatabaseAdapter } from './d1-adapter';
import { changesPublicContent } from '#lib/server/public-cache.js';
import { memoryD1 } from '../../test/memory-d1';

const MIGRATIONS = [
	'0001_init.sql',
	'0007_site_settings_drafts.sql',
	'0013_site_extensions.sql',
	'0017_site_settings.sql',
	'0044_linked_screens.sql',
	'0045_extension_sidebar.sql',
	'0061_template_parts.sql'
];

function seed(migrations = MIGRATIONS) {
	const raw = memoryD1(migrations);
	raw.raw.prepare(`INSERT INTO sites (id, user_id, name, slug) VALUES ('s1', 'u1', 'Site Exemple', 'site-exemple')`).run();
	return { raw, db: createD1DatabaseAdapter(raw) };
}

describe('template_parts (Full Site Editing)', () => {
	it('returns empty list when no template parts exist or migration is not yet applied', async () => {
		const { db } = seed();
		expect(await db.getTemplateParts('s1')).toEqual([]);
		expect(await db.getTemplatePart('s1', 'header')).toBeNull();

		const { db: oldDb } = seed(MIGRATIONS.slice(0, -1));
		expect(await oldDb.getTemplateParts('s1')).toEqual([]);
	});

	it('creates a draft, publishes it, preserves published_content on subsequent draft edits, and deletes cleanly', async () => {
		const { db } = seed();
		const draftV1 = { blocks: [{ id: 'b1', component: 'SiteLogo', props: {}, styles: {} }] };
		const created = await db.upsertTemplatePart('s1', 'header', draftV1, { title: 'En-tête' });
		expect(created.area).toBe('header');
		expect(created.status).toBe('draft');
		expect(created.content).toEqual(draftV1);
		expect(created.published_content).toBeNull();

		const published = await db.publishTemplatePart('s1', 'header');
		expect(published?.status).toBe('published');
		expect(published?.published_content).toEqual(draftV1);

		const draftV2 = { blocks: [{ id: 'b1', component: 'SiteLogo', props: { maxHeight: '42px' }, styles: {} }] };
		const edited = await db.upsertTemplatePart('s1', 'header', draftV2);
		expect(edited.content).toEqual(draftV2);
		expect(edited.published_content).toEqual(draftV1);

		await db.deleteTemplatePart('s1', 'header');
		expect(await db.getTemplatePart('s1', 'header')).toBeNull();
	});

	it('supports direct publish flag and respects public cache draft column rules', async () => {
		const { db } = seed();
		const footerBlocks = { blocks: [{ id: 'f1', component: 'Text', props: { content: '© 2026' }, styles: {} }] };
		const part = await db.upsertTemplatePart('s1', 'footer', footerBlocks, { publish: true });
		expect(part.status).toBe('published');
		expect(part.published_content).toEqual(footerBlocks);

		expect(changesPublicContent(`UPDATE template_parts SET title = ?, content = ?, updated_at = ? WHERE id = ?`)).toBe(false);
		expect(changesPublicContent(`UPDATE template_parts SET published_content = content, status = 'published', updated_at = ? WHERE id = ?`)).toBe(true);
		expect(changesPublicContent(`DELETE FROM template_parts WHERE site_id = ? AND area = ?`)).toBe(true);
	});
});
