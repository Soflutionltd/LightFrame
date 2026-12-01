import { describe, expect, it } from 'vitest';
import { listFavorites, setFavorite } from './extension-favorites';
import { memoryD1 } from '../../test/memory-d1';

describe('extensions favorites', () => {
	it('ajout, doublon ignoré, retrait, par compte', async () => {
		const db = memoryD1(['0020_extension_favorites.sql']);
		await setFavorite(db, 'u1', 'gallery', true);
		await setFavorite(db, 'u1', 'gallery', true);
		await setFavorite(db, 'u2', 'shop', true);
		expect(await listFavorites(db, 'u1')).toEqual(['gallery']);
		expect(await listFavorites(db, 'u2')).toEqual(['shop']);

		await setFavorite(db, 'u1', 'gallery', false);
		expect(await listFavorites(db, 'u1')).toEqual([]);
		expect(await listFavorites(db, 'u2')).toEqual(['shop']);
	});

	it('refuse un identifiant invalide', async () => {
		const db = memoryD1(['0020_extension_favorites.sql']);
		await expect(setFavorite(db, 'u1', 'Galerie d’art', true)).rejects.toThrow();
		expect(await listFavorites(db, 'u1')).toEqual([]);
	});
});
