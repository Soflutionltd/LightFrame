import { describe, expect, it } from 'vitest';
import { memoryD1 } from '../../test/memory-d1';
import { MAX_STORED_BYTES, expireStoredPages, readStoredPage, sweepStoredPages, writeStoredPage } from './page-store.js';

const KEY = 'https://site.example/a-propos?__lf=1';
const NOW = 1_000_000;
const store = () => memoryD1(['0054_page_cache.sql']);
const page = (overrides: Partial<Parameters<typeof writeStoredPage>[1]> = {}) => ({
	key: KEY,
	generation: 0,
	headers: [['content-type', 'text/html']] as Array<[string, string]>,
	body: '<h1>À propos</h1>',
	expiresAt: NOW + 300_000,
	...overrides
});
const count = (db: ReturnType<typeof store>) => (db.raw.prepare('SELECT COUNT(*) AS n FROM page_cache').get() as { n: number }).n;

describe('pages rangées dans la base', () => {
	it('ne trouve rien avant le premier rendu, et donne la version du contenu', async () => {
		expect(await readStoredPage(store(), KEY, NOW)).toEqual({ generation: 0, page: null });
	});

	it('relit la page rangée, en-têtes compris', async () => {
		const db = store();
		expect(await writeStoredPage(db, page())).toBe(true);
		expect(await readStoredPage(db, KEY, NOW)).toEqual({
			generation: 0,
			page: { headers: [['content-type', 'text/html']], body: '<h1>À propos</h1>' }
		});
	});

	it('ne sert pas la page d’une autre adresse', async () => {
		const db = store();
		await writeStoredPage(db, page());
		expect((await readStoredPage(db, 'https://site.example/contact?__lf=1', NOW)).page).toBeNull();
	});

	it('ne sert plus une page après un changement de contenu', async () => {
		const db = store();
		await writeStoredPage(db, page());
		await expireStoredPages(db);
		expect(await readStoredPage(db, KEY, NOW)).toEqual({ generation: 1, page: null });
	});

	it('ne sert jamais une page rendue avant un changement survenu pendant son rendu', async () => {
		const db = store();
		const before = await readStoredPage(db, KEY, NOW);
		await expireStoredPages(db);
		await writeStoredPage(db, page({ generation: before.generation, body: 'ancien contenu' }));
		expect((await readStoredPage(db, KEY, NOW)).page).toBeNull();
	});

	it('ne remplace pas la page d’une version récente par celle d’une version plus ancienne', async () => {
		const db = store();
		await expireStoredPages(db);
		await writeStoredPage(db, page({ generation: 1, body: 'nouveau contenu' }));
		await writeStoredPage(db, page({ generation: 0, body: 'ancien contenu' }));
		expect((await readStoredPage(db, KEY, NOW)).page?.body).toBe('nouveau contenu');
	});

	it('remplace la page d’une même adresse à la version suivante', async () => {
		const db = store();
		await writeStoredPage(db, page({ body: 'premier rendu' }));
		await expireStoredPages(db);
		await writeStoredPage(db, page({ generation: 1, body: 'second rendu' }));
		expect((await readStoredPage(db, KEY, NOW)).page?.body).toBe('second rendu');
		expect(count(db)).toBe(1);
	});

	it('ne sert plus une page arrivée au bout de sa durée de vie', async () => {
		const db = store();
		await writeStoredPage(db, page({ expiresAt: NOW }));
		expect((await readStoredPage(db, KEY, NOW)).page).toBeNull();
		expect((await readStoredPage(db, KEY, NOW - 1)).page).not.toBeNull();
	});

	it('refuse une page trop lourde pour une ligne de la base', async () => {
		const db = store();
		expect(await writeStoredPage(db, page({ body: 'é'.repeat(MAX_STORED_BYTES / 2) }))).toBe(false);
		expect(count(db)).toBe(0);
	});

	it('le ménage retire les pages périmées et celles d’une ancienne version, pas les autres', async () => {
		const db = store();
		await writeStoredPage(db, page({ key: 'ancienne-version' }));
		await expireStoredPages(db);
		await writeStoredPage(db, page({ key: 'perimee', generation: 1, expiresAt: NOW - 1 }));
		await writeStoredPage(db, page({ key: 'valide', generation: 1 }));
		await sweepStoredPages(db, NOW);
		expect(db.raw.prepare('SELECT cache_key FROM page_cache').all()).toEqual([{ cache_key: 'valide' }]);
	});

	it('signale une table d’état vide au lieu de servir sans contrôle de version', async () => {
		const db = store();
		db.raw.exec('DELETE FROM page_cache_state');
		await expect(readStoredPage(db, KEY, NOW)).rejects.toThrow('page_cache_state');
	});
});
