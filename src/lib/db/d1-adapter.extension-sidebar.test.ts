import { describe, expect, it } from 'vitest';
import { createD1DatabaseAdapter } from './d1-adapter';
import { memoryD1 } from '../../test/memory-d1';

const BEFORE = ['0001_init.sql', '0007_site_settings_drafts.sql', '0013_site_extensions.sql', '0017_site_settings.sql', '0044_linked_screens.sql'];

function seed(migrations = [...BEFORE, '0045_extension_sidebar.sql']) {
	const raw = memoryD1(migrations);
	raw.raw.prepare(`INSERT INTO sites (id, user_id, name, slug) VALUES ('s1', 'u1', 'Site Exemple', 'site-exemple')`).run();
	return { raw, db: createD1DatabaseAdapter(raw) };
}

const stored = (raw: ReturnType<typeof seed>['raw']) =>
	(raw.raw.prepare(`SELECT sidebar_hidden_extensions FROM sites WHERE id = 's1'`).get() as { sidebar_hidden_extensions: string })
		.sidebar_hidden_extensions;

describe('extensions masquées de la barre latérale', () => {
	it('aucune par défaut : un site existant garde son menu après la migration', async () => {
		const raw = memoryD1(BEFORE);
		raw.raw
			.prepare(
				`INSERT INTO sites (id, user_id, name, slug, extensions, linked_screens)
				 VALUES ('s1', 'u1', 'Site Exemple', 'site-exemple', '["gallery","shop"]', '[{"label":"Catalogue","path":"/admin/catalogue"}]')`
			)
			.run();
		raw.raw.exec(`ALTER TABLE sites ADD COLUMN sidebar_hidden_extensions TEXT NOT NULL DEFAULT '[]'`);
		const site = await createD1DatabaseAdapter(raw).getSite('s1');
		expect(site?.extensions).toEqual(['gallery', 'shop']);
		expect(site?.sidebar_hidden_extensions).toEqual([]);
		expect(site?.linked_screens).toEqual([{ label: 'Catalogue', path: '/admin/catalogue' }]);
	});

	it('sont enregistrées puis relues, sans toucher aux autres colonnes', async () => {
		const { db, raw } = seed();
		await db.updateSite('s1', { extensions: ['gallery', 'shop'] });
		const site = await db.updateSite('s1', { sidebar_hidden_extensions: ['shop'] });
		expect(site.sidebar_hidden_extensions).toEqual(['shop']);
		expect(site.extensions).toEqual(['gallery', 'shop']);
		expect(JSON.parse(stored(raw))).toEqual(['shop']);

		expect((await db.updateSite('s1', { name: 'Renommé' })).sidebar_hidden_extensions).toEqual(['shop']);
	});

	it('n’enregistre que des identifiants connus, sans doublon', async () => {
		const { db, raw } = seed();
		await db.updateSite('s1', { sidebar_hidden_extensions: ['shop', 'retiree', 'shop'] as never });
		expect(JSON.parse(stored(raw))).toEqual(['shop']);
	});

	it('ignore un identifiant inconnu en base et refuse une valeur qui n’est pas une liste', async () => {
		const { db, raw } = seed();
		raw.raw.prepare(`UPDATE sites SET sidebar_hidden_extensions = '["retiree","gallery"]' WHERE id = 's1'`).run();
		expect((await db.getSite('s1'))?.sidebar_hidden_extensions).toEqual(['gallery']);
		raw.raw.prepare(`UPDATE sites SET sidebar_hidden_extensions = '"gallery"' WHERE id = 's1'`).run();
		await expect(db.getSite('s1')).rejects.toThrow();
	});

	it('le réglage d’un écran relié est enregistré puis relu', async () => {
		const { db } = seed();
		const screens = [
			{ label: 'Catalogue', path: '/admin/catalogue', sidebar: false as const },
			{ label: 'Stocks', path: '/admin/stocks' }
		];
		expect((await db.updateSite('s1', { linked_screens: screens })).linked_screens).toEqual(screens);
	});

	it('signale la migration manquante', async () => {
		const { db } = seed(BEFORE);
		await expect(db.getSite('s1')).rejects.toThrow('0045_extension_sidebar');
	});
});
