import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import type { D1Like } from './d1-adapter';
import {
	findRedirect,
	listNotFound,
	listRedirects,
	normalizePath,
	pageUrlPath,
	recordNotFound,
	redirectMovedPath,
	saveRedirect,
	shouldLogNotFound,
	validateRedirect
} from './redirects';

const SITE = 'site-1';

function memoryD1(): { db: D1Like; raw: DatabaseSync } {
	const raw = new DatabaseSync(':memory:');
	raw.exec(readFileSync('migrations/0012_seo.sql', 'utf8'));
	const db: D1Like = {
		prepare(query: string) {
			const statement = (values: unknown[]) => ({
				bind: (...next: unknown[]) => statement(next),
				first: async <T>() => (raw.prepare(query).get(...(values as SQLInputValue[])) as T | undefined) ?? null,
				all: async <T>() => ({ results: raw.prepare(query).all(...(values as SQLInputValue[])) as T[] }),
				run: async () => raw.prepare(query).run(...(values as SQLInputValue[]))
			});
			return statement([]);
		}
	};
	return { db, raw };
}

describe('normalizePath', () => {
	it('encode et retire la barre finale', () => {
		expect(normalizePath('/œuvres/')).toBe('/%C5%93uvres');
		expect(() => normalizePath('//evil.com')).toThrow();
		expect(() => normalizePath('a-propos')).toThrow();
		expect(normalizePath('/a//b/')).toBe('/a/b');
	});
});

describe('validateRedirect', () => {
	it('refuse les adresses réservées, identiques ou dangereuses', () => {
		expect(() => validateRedirect('/admin/x', '/a')).toThrow(/réservée/);
		// Un lien à jeton n'est jamais une page du site : ni règle, ni entrée au journal des 404.
		expect(() => validateRedirect('/lf-speed/jeton', '/a')).toThrow(/réservée/);
		expect(() => validateRedirect('/', '/a')).toThrow(/réservée/);
		expect(() => validateRedirect('/a/', '/a')).toThrow(/identiques/);
		expect(() => validateRedirect('/a', 'javascript:alert(1)')).toThrow();
		expect(() => validateRedirect('/a', '//evil.com')).toThrow();
	});

	it('accepte un chemin avec paramètres et une adresse externe', () => {
		expect(validateRedirect('/ancien', '/nouveau/?ref=x')).toEqual({ from: '/ancien', to: '/nouveau?ref=x' });
		expect(validateRedirect('/boutique', 'https://shop.example.com/a')).toEqual({
			from: '/boutique',
			to: 'https://shop.example.com/a'
		});
	});
});

describe('pageUrlPath', () => {
	it('accueil, page normale, gabarit', () => {
		expect(pageUrlPath({ slug: 'x', is_homepage: true })).toBe('/');
		expect(pageUrlPath({ slug: '/artistes/marie', is_homepage: false })).toBe('/artistes/marie');
		expect(pageUrlPath({ slug: '_templates/artiste', is_homepage: false })).toBeNull();
	});
});

describe('saveRedirect', () => {
	let db: D1Like;
	beforeEach(() => {
		db = memoryD1().db;
	});

	it('aplatit les chaînes : A→B puis B→C donne A→C et B→C', async () => {
		await redirectMovedPath(db, SITE, '/a', '/b');
		await redirectMovedPath(db, SITE, '/b', '/c');
		expect((await findRedirect(db, SITE, '/a'))?.to_path).toBe('/c');
		expect((await findRedirect(db, SITE, '/b'))?.to_path).toBe('/c');
	});

	it('retour à l’ancienne adresse : pas de boucle', async () => {
		await redirectMovedPath(db, SITE, '/a', '/b');
		await redirectMovedPath(db, SITE, '/b', '/a');
		expect(await findRedirect(db, SITE, '/a')).toBeNull();
		expect((await findRedirect(db, SITE, '/b'))?.to_path).toBe('/a');
	});

	it('une cible qui redirige est suivie, une boucle manuelle est refusée', async () => {
		await saveRedirect(db, { siteId: SITE, from: '/b', to: '/c', source: 'manual' });
		await saveRedirect(db, { siteId: SITE, from: '/a', to: '/b', source: 'manual' });
		expect((await findRedirect(db, SITE, '/a'))?.to_path).toBe('/c');
		await expect(saveRedirect(db, { siteId: SITE, from: '/c', to: '/a', source: 'manual' })).rejects.toThrow(
			/boucle/
		);
		expect(await listRedirects(db, SITE)).toHaveLength(2);
	});

	it('une adresse redirigée sort de la liste des 404', async () => {
		await recordNotFound(db, SITE, '/vieux', 'google.com');
		await recordNotFound(db, SITE, '/vieux', null);
		const [entry] = await listNotFound(db, SITE);
		expect(entry).toMatchObject({ path: '/vieux', hits: 2, referrer: 'google.com' });
		await saveRedirect(db, { siteId: SITE, from: '/vieux', to: '/neuf', source: 'manual' });
		expect(await listNotFound(db, SITE)).toHaveLength(0);
	});
});

describe('shouldLogNotFound', () => {
	it('ignore les sondes et les fichiers, garde les pages', () => {
		expect(shouldLogNotFound('/wp-login.php')).toBe(false);
		expect(shouldLogNotFound('/.env')).toBe(false);
		expect(shouldLogNotFound('/favicon.ico')).toBe(false);
		expect(shouldLogNotFound('/api/x')).toBe(false);
		// Le jeton d'un lien partagé mort ne doit pas finir dans le journal.
		expect(shouldLogNotFound('/lf-speed/jeton')).toBe(false);
		expect(shouldLogNotFound('/ancienne-page')).toBe(true);
		expect(shouldLogNotFound('/ancienne-page.html')).toBe(true);
	});
});
