import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { D1Like } from '#lib/db/d1-adapter.js';
import { indexNowState, setIndexNowEnabled, siteOrigin, submitToIndexNow } from './indexnow';

vi.mock('#lib/db/server.js', () => ({ getServerD1: vi.fn(), getServerDb: vi.fn() }));
vi.mock('#lib/server/site-loader.js', () => ({ isSiteInstance: vi.fn() }));

function memoryD1(): D1Like {
	const raw = new DatabaseSync(':memory:');
	raw.exec(readFileSync('migrations/0012_seo.sql', 'utf8'));
	return {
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
}

afterEach(() => vi.unstubAllGlobals());

describe('siteOrigin', () => {
	it('domaine du site, sinon origine de la requête', () => {
		expect(siteOrigin({ custom_domain: 'https://galerie-exemple.fr/' }, 'https://x.workers.dev')).toBe(
			'https://galerie-exemple.fr'
		);
		expect(siteOrigin({ custom_domain: '' }, 'https://x.workers.dev')).toBe('https://x.workers.dev');
	});
});

describe('submitToIndexNow', () => {
	it('envoie host, clé, emplacement et adresses absolues, puis note le statut', async () => {
		const db = memoryD1();
		const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 202 }));
		vi.stubGlobal('fetch', fetchMock);

		expect(await submitToIndexNow(db, 's1', 'https://galerie-exemple.fr', ['/a'])).toBeNull();
		const key = await setIndexNowEnabled(db, 's1', true);
		expect(key).toMatch(/^[a-f0-9]{32}$/);

		expect(await submitToIndexNow(db, 's1', 'https://galerie-exemple.fr', ['/a', '/a', '/oeuvres/b'])).toBe(202);
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('https://api.indexnow.org/indexnow');
		const body = JSON.parse(String(init.body));
		expect(body).toEqual({
			host: 'galerie-exemple.fr',
			key,
			keyLocation: `https://galerie-exemple.fr/${key}.txt`,
			urlList: ['https://galerie-exemple.fr/a', 'https://galerie-exemple.fr/oeuvres/b']
		});
		expect(await indexNowState(db, 's1')).toMatchObject({ key, lastStatus: 202, lastCount: 2 });
	});

	it('jamais depuis un domaine local', async () => {
		const db = memoryD1();
		await setIndexNowEnabled(db, 's1', true);
		const fetchMock = vi.fn();
		vi.stubGlobal('fetch', fetchMock);
		expect(await submitToIndexNow(db, 's1', 'http://localhost:5191', ['/a'])).toBeNull();
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('jamais depuis une adresse provisoire workers.dev', async () => {
		const db = memoryD1();
		await setIndexNowEnabled(db, 's1', true);
		const fetchMock = vi.fn();
		vi.stubGlobal('fetch', fetchMock);
		expect(await submitToIndexNow(db, 's1', 'https://galerie-exemple.exemple.workers.dev', ['/a'])).toBeNull();
		expect(fetchMock).not.toHaveBeenCalled();
	});
});
