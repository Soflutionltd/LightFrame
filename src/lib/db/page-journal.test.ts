/**
 * Journal des modifications, versions automatiques et menus créés en brouillon,
 * sur un vrai SQLite portant les migrations.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { memoryD1 } from '../../test/memory-d1';
import { createD1DatabaseAdapter } from './d1-adapter';
import { autoVersionsToDrop, journalItems } from './page-journal';
import type { PageContent } from '#lib/types/page.js';

const MIGRATIONS = [
	'0000_auth.sql',
	'0001_init.sql',
	'0003_page_publish_model.sql',
	'0007_site_settings_drafts.sql',
	'0012_seo.sql',
	'0021_page_revisions.sql',
	'0025_scheduled_publish.sql',
	'0034_page_changes.sql',
	'0038_page_comments.sql',
	'0049_page_parent.sql'
];

function text(value: string): PageContent {
	return { blocks: [{ id: 'b1', component: 'Text', props: { content: value }, styles: {} }] };
}

describe('journal de la page', () => {
	let d1: ReturnType<typeof memoryD1>;
	let db: ReturnType<typeof createD1DatabaseAdapter>;
	let pageId: string;

	beforeEach(async () => {
		d1 = memoryD1(MIGRATIONS);
		db = createD1DatabaseAdapter(d1);
		const page = await db.createPage({ site_id: 'site-1', title: 'Contact', slug: 'contact', content: text('départ') });
		pageId = page.id;
	});

	it('garde chaque écriture qui change le contenu, avec son auteur et le champ modifié', async () => {
		await db.updatePage(pageId, { content: text('un') }, { editorId: 'ana' });
		await db.updatePage(pageId, { content: text('deux') }, { editorId: 'matt' });
		const changes = await db.listPageChanges(pageId, 10);
		expect(changes.map((change) => change.edited_by)).toEqual([['matt'], ['ana']]);
		expect(changes[0].revision).toBe(2);
		expect(changes[0].items).toEqual([
			{
				id: 'b1',
				component: 'Text',
				excerpt: 'deux',
				kind: 'modified',
				moved: false,
				fields: [{ key: 'props.content', before: 'un', after: 'deux' }]
			}
		]);
	});

	it('rattache chaque écriture à la version qui garde le brouillon d’avant, quand il y en a une', async () => {
		await db.updatePage(pageId, { content: text('un') }, { editorId: 'ana' });
		await db.savePageVersion(pageId, { createdBy: 'ana', kind: 'save' });
		await db.updatePage(pageId, { content: text('deux') }, { editorId: 'ana' });
		await db.updatePage(pageId, { content: text('trois') }, { editorId: 'ana' });
		await db.updatePage(pageId, { content: text('quatre') }, { editorId: 'ana' });
		const [quatre, trois, deux, un] = await db.listPageChanges(pageId, 10);
		const versions = await db.listPageVersions(pageId);
		// « départ » gardé avant « un », la version enregistrée « un » avant « deux », une automatique avant « trois ».
		expect(un.before_version_id).toBe(versions.find((version) => version.kind === 'initial')?.id);
		expect(deux.before_version_id).toBe(versions.find((version) => version.kind === 'save')?.id);
		const auto = await d1.prepare("SELECT id FROM page_versions WHERE kind = 'auto'").first<{ id: string }>();
		expect(trois.before_version_id).toBe(auto?.id);
		// Dans la minute : rien de gardé avant « quatre », qui rejoint le groupe de « trois ».
		expect(quatre.before_version_id).toBeNull();

		await d1.prepare("DELETE FROM page_versions WHERE kind = 'auto'").run();
		expect((await db.listPageChanges(pageId, 10))[1].before_version_id).toBeNull();
	});

	it('note une restauration, avec le brouillon remplacé comme point de retour', async () => {
		await db.updatePage(pageId, { content: text('un') }, { editorId: 'ana' });
		const initial = (await db.listPageVersions(pageId)).find((version) => version.kind === 'initial');
		await db.revertPage(pageId, initial?.id, { editorId: 'matt' });
		const [restored] = await db.listPageChanges(pageId, 10);
		expect(restored.edited_by).toEqual(['matt']);
		expect(restored.items[0].fields).toEqual([{ key: 'props.content', before: 'un', after: 'départ' }]);
		const replaced = (await db.listPageVersions(pageId)).find((version) => version.kind === 'restore');
		expect(restored.before_version_id).toBe(replaced?.id);
	});

	it('ne note rien quand le contenu ne change pas', async () => {
		await db.updatePage(pageId, { content: text('départ') }, { editorId: 'ana' });
		await db.updatePage(pageId, { title: 'Nous écrire' }, { editorId: 'ana' });
		expect(await db.listPageChanges(pageId, 10)).toEqual([]);
	});

	it('garde le brouillon d’avant au plus une fois par minute, hors de la liste des versions', async () => {
		await db.updatePage(pageId, { content: text('un') }, { editorId: 'ana' });
		// Le brouillon de départ est déjà gardé (« avant les modifications ») : pas de doublon automatique.
		expect(await autoContents(d1, pageId)).toEqual([]);

		await db.savePageVersion(pageId, { createdBy: 'ana', kind: 'save' });
		await db.updatePage(pageId, { content: text('deux') }, { editorId: 'ana' });
		await db.updatePage(pageId, { content: text('trois') }, { editorId: 'ana' });
		// « un » est la version enregistrée ; « deux » est gardé automatiquement avant « trois ».
		expect(await autoContents(d1, pageId)).toEqual(['deux']);

		await db.updatePage(pageId, { content: text('quatre') }, { editorId: 'ana' });
		expect(await autoContents(d1, pageId)).toEqual(['deux']);

		const twoMinutesAgo = new Date(Date.now() - 120_000).toISOString();
		await d1.prepare("UPDATE page_versions SET created_at = ? WHERE kind = 'auto'").bind(twoMinutesAgo).run();
		await db.updatePage(pageId, { content: text('cinq') }, { editorId: 'ana' });
		expect(await autoContents(d1, pageId)).toEqual(['quatre', 'deux']);

		expect((await db.listPageVersions(pageId)).some((version) => version.kind === 'auto')).toBe(false);
	});

	it('reprend une version automatique dans le brouillon', async () => {
		await db.updatePage(pageId, { content: text('un') }, { editorId: 'ana' });
		await db.savePageVersion(pageId, { createdBy: 'ana', kind: 'save' });
		await db.updatePage(pageId, { content: text('deux') }, { editorId: 'ana' });
		await db.updatePage(pageId, { content: text('trois') }, { editorId: 'ana' });
		const auto = await d1.prepare("SELECT id FROM page_versions WHERE kind = 'auto'").first<{ id: string }>();
		const reverted = await db.revertPage(pageId, auto?.id, { editorId: 'ana' });
		expect(reverted.content).toEqual(text('deux'));
	});

	it('efface le journal avec la page', async () => {
		await db.updatePage(pageId, { content: text('un') }, { editorId: 'ana' });
		await db.deletePage(pageId);
		expect(await db.listPageChanges(pageId, 10)).toEqual([]);
	});
});

async function autoContents(d1: ReturnType<typeof memoryD1>, pageId: string): Promise<string[]> {
	const { results } = await d1
		.prepare("SELECT content FROM page_versions WHERE page_id = ? AND kind = 'auto' ORDER BY created_at DESC, rowid DESC")
		.bind(pageId)
		.all<{ content: string }>();
	return (results ?? []).map((row) => (JSON.parse(row.content) as PageContent).blocks[0].props?.content as string);
}

describe('journalItems', () => {
	it('abrège les longues valeurs', () => {
		const long = 'mot '.repeat(200);
		const [item] = journalItems(text('court').blocks, text(long).blocks);
		expect(item.fields[0].after.length).toBe(300);
		expect(item.fields[0].after.endsWith('…')).toBe(true);
	});
});

describe('autoVersionsToDrop', () => {
	const now = Date.parse('2026-06-30T12:00:00.000Z');
	const at = (iso: string) => ({ id: iso, created_at: iso });

	it('garde tout pendant 24 h', () => {
		expect(autoVersionsToDrop([at('2026-06-30T11:59:00.000Z'), at('2026-06-30T11:58:00.000Z'), at('2026-06-29T12:30:00.000Z')], now)).toEqual([]);
	});

	it('garde ensuite la plus récente de chaque heure, puis de chaque jour, et rien après un an', () => {
		const dropped = autoVersionsToDrop(
			[
				at('2026-06-28T10:50:00.000Z'),
				at('2026-06-28T10:10:00.000Z'),
				at('2026-06-28T09:10:00.000Z'),
				at('2026-04-02T18:00:00.000Z'),
				at('2026-04-02T08:00:00.000Z'),
				at('2025-06-01T08:00:00.000Z')
			],
			now
		);
		expect(dropped).toEqual(['2026-06-28T10:10:00.000Z', '2026-04-02T08:00:00.000Z', '2025-06-01T08:00:00.000Z']);
	});
});

describe('menu neuf', () => {
	it('naît en brouillon et n’est en ligne qu’à la publication des réglages', async () => {
		const db = createD1DatabaseAdapter(memoryD1(MIGRATIONS));
		const items = [{ id: 'm1', label: 'Contact', url: '/contact' }];
		const menu = await db.createMenu('site-1', 'Menu principal', 'primary', items);
		expect(menu.items).toEqual(items);
		expect(menu.published_items).toEqual([]);
		expect((await db.getSiteSettingsDrafts('site-1')).menus).toEqual(['Menu principal']);

		await db.publishSiteSettings('site-1');
		expect((await db.getMenu(menu.id))?.published_items).toBeNull();
		expect((await db.getSiteSettingsDrafts('site-1')).menus).toEqual([]);
	});

	it('est en ligne tout de suite quand son créateur le demande', async () => {
		const db = createD1DatabaseAdapter(memoryD1(MIGRATIONS));
		const menu = await db.createMenu('site-1', 'Pied de page', 'footer', [{ id: 'm1', label: 'Contact', url: '/contact' }], { online: true });
		expect(menu.published_items).toBeNull();
		expect((await db.getSiteSettingsDrafts('site-1')).menus).toEqual([]);
	});
});
