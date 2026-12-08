import { describe, expect, it } from 'vitest';
import { createD1DatabaseAdapter } from './d1-adapter';
import { LinkedScreenError } from '#lib/extensions/linked-screens.js';
import { memoryD1 } from '../../test/memory-d1';

const SITE_MIGRATIONS = ['0001_init.sql', '0007_site_settings_drafts.sql', '0013_site_extensions.sql', '0017_site_settings.sql'];

function seed(migrations = [...SITE_MIGRATIONS, '0044_linked_screens.sql', '0045_extension_sidebar.sql']) {
	const raw = memoryD1(migrations);
	raw.raw.prepare(`INSERT INTO sites (id, user_id, name, slug) VALUES ('s1', 'u1', 'Site Exemple', 'site-exemple')`).run();
	return { raw, db: createD1DatabaseAdapter(raw) };
}

const stored = (raw: ReturnType<typeof seed>['raw']) =>
	(raw.raw.prepare(`SELECT linked_screens FROM sites WHERE id = 's1'`).get() as { linked_screens: string }).linked_screens;

describe('écrans reliés d’un site', () => {
	it('sont vides par défaut', async () => {
		const { db } = seed();
		expect((await db.getSite('s1'))?.linked_screens).toEqual([]);
	});

	it('sont enregistrés puis relus, sans toucher aux autres colonnes', async () => {
		const { db, raw } = seed();
		const screens = [
			{ label: 'Catalogue', path: '/admin/catalogue' },
			{ label: 'Stocks', path: '/admin/stocks' }
		];
		const site = await db.updateSite('s1', { linked_screens: screens });
		expect(site.linked_screens).toEqual(screens);
		expect(site.extensions).toEqual([]);
		expect(JSON.parse(stored(raw))).toEqual(screens);

		expect((await db.updateSite('s1', { name: 'Renommé' })).linked_screens).toEqual(screens);
	});

	it('refuse d’enregistrer une liste invalide et garde l’ancienne', async () => {
		const { db, raw } = seed();
		await db.updateSite('s1', { linked_screens: [{ label: 'Catalogue', path: '/admin/catalogue' }] });
		await expect(
			db.updateSite('s1', { linked_screens: [{ label: 'Ailleurs', path: '//autre.example/admin' }] })
		).rejects.toBeInstanceOf(LinkedScreenError);
		expect(JSON.parse(stored(raw))).toEqual([{ label: 'Catalogue', path: '/admin/catalogue' }]);
	});

	it('ne rend pas en lien une entrée abîmée en base', async () => {
		const { db, raw } = seed();
		raw.raw
			.prepare(`UPDATE sites SET linked_screens = ? WHERE id = 's1'`)
			.run(JSON.stringify([{ label: 'Ailleurs', path: 'https://autre.example' }, { label: 'Catalogue', path: '/admin/catalogue' }]));
		expect((await db.getSite('s1'))?.linked_screens).toEqual([{ label: 'Catalogue', path: '/admin/catalogue' }]);
	});

	it('signale la migration manquante', async () => {
		const { db } = seed(SITE_MIGRATIONS);
		await expect(db.getSite('s1')).rejects.toThrow('0044_linked_screens');
	});
});
