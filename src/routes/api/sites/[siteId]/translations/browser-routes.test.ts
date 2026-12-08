import { readdirSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryD1 } from '../../../../../test/memory-d1';
import { textHash } from '#lib/content-i18n/strings.js';
import { enqueue, listQueue, readTranslations } from '#lib/server/content-i18n/store.js';

const SITE = 'site-aaa1';
let db: ReturnType<typeof memoryD1>;

// La base du serveur est celle du test : sites, rôles, réglages et file y sont de vraies lignes.
vi.mock('#lib/db/server.js', () => ({
	getServerD1: () => db,
	getServerDb: () => ({
		getSite: async (id: string) => (await db.prepare('SELECT id, user_id, name FROM sites WHERE id = ?1').bind(id).first<{ id: string; user_id: string; name: string }>()) ?? null
	})
}));

const batchRoute = await import('./browser-batch/+server');
const resultRoute = await import('./browser-result/+server');

beforeEach(async () => {
	db = memoryD1(readdirSync('migrations').filter((file) => file.endsWith('.sql')).sort());
	const run = (sql: string, ...values: string[]) => db.raw.prepare(sql).run(...values);
	run(`INSERT INTO sites (id, user_id, name, slug, settings) VALUES ('${SITE}', 'alice', 'Galerie', 'galerie', '{"language":"fr","languages":["en"]}')`);
	run(`INSERT INTO site_members (site_id, user_id, role) VALUES ('${SITE}', 'edith', 'editor'), ('${SITE}', 'aurel', 'author')`);
	run(`INSERT INTO pages (id, site_id, title, slug, content, status) VALUES ('pg1', '${SITE}', 'À propos', 'a-propos', '{"blocks":[]}', 'published')`);
	run(`INSERT INTO translation_settings (site_id, provider, browser_engine) VALUES ('${SITE}', 'off', 'lingojet')`);
	await enqueue(db, { siteId: SITE, type: 'page', id: 'pg1' });
});

/** Les deux routes, appelées de la même façon : le test ne remplit de l'événement que ce qu'elles lisent. */
type Handler = (event: { params: { siteId: string }; locals: { user?: { id: string } }; request: Request }) => Response | Promise<Response>;
const batch = batchRoute.POST as unknown as Handler;
const result = resultRoute.POST as unknown as Handler;

async function call(handler: Handler, body: unknown, userId: string | null = 'edith', siteId = SITE): Promise<{ status: number; body?: unknown }> {
	const event = {
		params: { siteId },
		locals: { user: userId ? { id: userId } : undefined },
		request: new Request(`https://site.example/api/sites/${siteId}/translations/x`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: typeof body === 'string' ? body : JSON.stringify(body)
		})
	};
	try {
		const response = await handler(event);
		return { status: response.status, body: await response.json() };
	} catch (cause) {
		return { status: (cause as { status?: number }).status ?? 500 };
	}
}

const title = { key: 'f:title', hash: textHash('À propos'), value: 'About' };

describe('routes de la traduction dans le navigateur', () => {
	it('donne un lot à un éditeur, puis range son résultat et vide la file', async () => {
		expect(await call(batch, {})).toEqual({
			status: 200,
			body: { batch: { type: 'page', id: 'pg1', source: 'fr', target: 'en', items: [{ key: 'f:title', format: 'plain', text: 'À propos', hash: title.hash }] }, waiting: 1 }
		});
		expect(await call(result, { type: 'page', id: 'pg1', lang: 'en', items: [title] })).toEqual({ status: 200, body: { stored: 1, rejected: [], skipped: 0 } });
		expect((await readTranslations(db, { siteId: SITE, type: 'page', id: 'pg1' }, 'en')).get('f:title')).toMatchObject({ value: 'About', origin: 'machine', reviewed: false });
		expect(await call(batch, { prefer: 'en' })).toEqual({ status: 200, body: { batch: null, waiting: 0 } });
		expect(await listQueue(db, SITE)).toHaveLength(0);
	});

	it('refuse l’appel sans session, sans rôle sur le site, ou avec un rôle sous éditeur', async () => {
		for (const handler of [batch, result]) {
			const body = handler === batch ? {} : { type: 'page', id: 'pg1', lang: 'en', items: [title] };
			expect((await call(handler, body, null)).status).toBe(401);
			expect((await call(handler, body, 'inconnu')).status).toBe(404);
			expect((await call(handler, body, 'aurel')).status).toBe(403);
			expect((await call(handler, body, 'alice', 'site-absent')).status).toBe(404);
		}
		expect((await readTranslations(db, { siteId: SITE, type: 'page', id: 'pg1' }, 'en')).size).toBe(0);
		expect(await listQueue(db, SITE)).toHaveLength(1);
	});

	it('refuse une demande mal formée ou trop grosse', async () => {
		expect((await call(batch, 'pas du json')).status).toBe(400);
		expect((await call(batch, { prefer: 12 })).status).toBe(400);
		expect((await call(batch, { tried: ['x'.repeat(300_000)] })).status).toBe(400);
		expect((await call(result, { type: 'page', id: 'pg1', lang: 'en', items: [] })).status).toBe(400);
		expect((await call(result, { type: 'page', id: 'pg1', lang: 'en', items: [{ ...title, value: 7 }] })).status).toBe(400);
	});

	it('refuse tout quand le moteur du site n’est pas Lingojet', async () => {
		db.raw.prepare(`UPDATE translation_settings SET provider = 'mymemory', browser_engine = '' WHERE site_id = '${SITE}'`).run();
		expect((await call(batch, {})).status).toBe(409);
		expect((await call(result, { type: 'page', id: 'pg1', lang: 'en', items: [title] })).status).toBe(409);
		expect((await readTranslations(db, { siteId: SITE, type: 'page', id: 'pg1' }, 'en')).size).toBe(0);
		expect(await listQueue(db, SITE)).toHaveLength(1);
	});
});
