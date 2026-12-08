import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { memoryD1 } from '../../../test/memory-d1';
import { textHash } from '#lib/content-i18n/strings.js';
import { browserRef, nextBrowserBatch, parseBrowserBatchRequest, parseBrowserResult, saveBrowserResult, type BrowserContext } from './browser';
import { runQueue, type EngineContext } from './engine';
import { getTranslationSettings, PROVIDER_CHOICES, saveTranslationSettings } from './settings';
import { enqueue, listQueue, readSlugs, readTranslations, writeTranslations } from './store';

const SECRET = 'un-secret-d-instance-assez-long-pour-les-tests';
const SITE = 'site-aaa1';
const migrations = () => readdirSync('migrations').filter((file) => file.endsWith('.sql')).sort();

function setup() {
	const db = memoryD1(migrations());
	const run = (sql: string, ...values: (string | number | null)[]) => db.raw.prepare(sql).run(...values);
	run(`INSERT INTO sites (id, user_id, name, slug, settings) VALUES ('${SITE}', 'u1', 'Galerie', 'galerie', '{"language":"fr","languages":["en","de"]}')`);
	const content = JSON.stringify({ blocks: [{ id: 'h', component: 'Heading', props: { text: 'Bienvenue' }, styles: {} }] });
	run(`INSERT INTO pages (id, site_id, title, slug, content, published_content, status) VALUES ('pg1', '${SITE}', 'À propos', 'a-propos', ?, ?, 'published')`, content, content);
	run(`INSERT INTO posts (id, site_id, title, slug, status, content_doc) VALUES ('p1', '${SITE}', 'Vernissage', 'vernissage', 'published', ?)`, JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Venez ' }, { type: 'text', text: 'nombreux', marks: [{ type: 'bold' }] }] }] }));
	let clock = Date.parse('2026-12-03T10:00:00Z');
	const ctx: BrowserContext = { db, now: () => new Date((clock += 1000)) };
	const owner = (type: 'page' | 'post', id: string) => ({ siteId: SITE, type, id });
	const queue = async (type: 'page' | 'post', id: string) => enqueue(db, owner(type, id), ctx.now());
	return { db, run, ctx, owner, queue };
}

const MARKED = 'Venez <1>nombreux</1>';

describe('réglage du moteur Lingojet', () => {
	it('accepte le choix lingojet et garde les réglages déjà enregistrés par la migration', async () => {
		expect(PROVIDER_CHOICES).toContain('lingojet');
		const before = migrations().filter((file) => file < '0047');
		const db = memoryD1(before);
		db.raw.prepare(`INSERT INTO translation_settings (site_id, provider, mymemory_email, excluded) VALUES ('${SITE}', 'mymemory', 'contact@example.com', '["page:pg1"]')`).run();
		for (const file of migrations().filter((name) => name >= '0047')) db.raw.exec(readFileSync(`migrations/${file}`, 'utf8'));
		expect(await getTranslationSettings(db, SITE)).toEqual({ provider: 'mymemory', hasGoogleKey: false, myMemoryEmail: 'contact@example.com', excluded: ['page:pg1'] });
		await saveTranslationSettings(db, SITE, { provider: 'lingojet', googleKey: '', removeGoogleKey: false, myMemoryEmail: 'contact@example.com', excluded: ['page:pg1'] }, SECRET);
		expect(await getTranslationSettings(db, SITE)).toEqual({ provider: 'lingojet', hasGoogleKey: false, myMemoryEmail: 'contact@example.com', excluded: ['page:pg1'] });
		// Une version antérieure, remise en place, lit « traduction coupée » : aucune valeur qu'elle ne connaît pas.
		expect(db.raw.prepare(`SELECT provider, browser_engine FROM translation_settings WHERE site_id = '${SITE}'`).get()).toEqual({ provider: 'off', browser_engine: 'lingojet' });
		// Revenir à un moteur du Worker efface le choix du navigateur.
		await saveTranslationSettings(db, SITE, { provider: 'google', googleKey: 'AIzaSyD-une-cle-de-test-assez-longue', removeGoogleKey: false, myMemoryEmail: '', excluded: [] }, SECRET);
		expect(db.raw.prepare(`SELECT provider, browser_engine FROM translation_settings WHERE site_id = '${SITE}'`).get()).toEqual({ provider: 'google', browser_engine: '' });
		expect((await getTranslationSettings(db, SITE)).provider).toBe('google');
		expect(() => db.raw.prepare(`INSERT INTO translation_settings (site_id, provider) VALUES ('autre', 'lingojet')`).run()).toThrow();
		expect(() => db.raw.prepare(`INSERT INTO translation_settings (site_id, browser_engine) VALUES ('autre', 'inconnu')`).run()).toThrow();
	});

	it('laisse la file intacte côté Worker quand le site traduit dans le navigateur', async () => {
		const { db, ctx, queue } = setup();
		await queue('page', 'pg1');
		let asked = 0;
		const engine: EngineContext = { db, now: ctx.now, inBrowser: async () => true, provider: async () => ((asked += 1), null) };
		expect(await runQueue(engine, { deadline: Date.now() + 60_000 }, SITE)).toMatchObject({ processed: 0, translated: 0, waiting: 1 });
		expect(asked).toBe(0);
		expect(await listQueue(db, SITE)).toHaveLength(1);
		// Sans ce signal, un site sans moteur voit son contenu sortir de la file sans être traduit.
		await runQueue({ ...engine, inBrowser: async () => false }, { deadline: Date.now() + 60_000 }, SITE);
		expect(await listQueue(db, SITE)).toHaveLength(0);
	});
});

describe('lot donné au navigateur', () => {
	it('donne les textes d’un contenu dans une langue, avec leur format et leur empreinte', async () => {
		const { ctx, queue } = setup();
		await queue('page', 'pg1');
		await queue('post', 'p1');
		const answer = await nextBrowserBatch(ctx, SITE);
		expect(answer.waiting).toBe(2);
		expect(answer.batch).toEqual({
			type: 'page',
			id: 'pg1',
			source: 'fr',
			target: 'en',
			items: [
				{ key: 'f:title', format: 'plain', text: 'À propos', hash: textHash('À propos') },
				{ key: 'b:h.text', format: 'plain', text: 'Bienvenue', hash: textHash('Bienvenue') }
			]
		});
	});

	it('passe à la langue suivante, puis au contenu suivant, et vide la file', async () => {
		const { db, ctx, queue } = setup();
		await queue('page', 'pg1');
		await queue('post', 'p1');
		const seen: string[] = [];
		for (let round = 0; round < 10; round += 1) {
			const { batch } = await nextBrowserBatch(ctx, SITE);
			if (!batch) break;
			seen.push(`${batch.type}:${batch.id}:${batch.target}`);
			await saveBrowserResult(ctx, SITE, { type: batch.type, id: batch.id, lang: batch.target, items: batch.items.map((item) => ({ key: item.key, hash: item.hash, value: item.format === 'marked' ? `${batch.target} <1>x</1>` : `${batch.target}:${item.text}` })) });
		}
		expect(seen).toEqual(['page:pg1:en', 'page:pg1:de', 'post:p1:en', 'post:p1:de']);
		expect(await listQueue(db, SITE)).toHaveLength(0);
		expect((await nextBrowserBatch(ctx, SITE)).waiting).toBe(0);
	});

	it('fait passer d’abord la langue que le navigateur a déjà chargée', async () => {
		const { ctx, queue, db, owner } = setup();
		await queue('page', 'pg1');
		await queue('post', 'p1');
		// La page est déjà traduite en allemand : seul l'article attend encore cette langue.
		await writeTranslations(db, owner('page', 'pg1'), 'de', [
			{ key: 'f:title', value: 'Über uns', sourceHash: textHash('À propos'), origin: 'machine', reviewed: false },
			{ key: 'b:h.text', value: 'Willkommen', sourceHash: textHash('Bienvenue'), origin: 'machine', reviewed: false }
		]);
		expect((await nextBrowserBatch(ctx, SITE, 'de')).batch).toMatchObject({ type: 'post', id: 'p1', target: 'de' });
		expect((await nextBrowserBatch(ctx, SITE)).batch).toMatchObject({ type: 'page', id: 'pg1', target: 'en' });
		// Langue chargée que plus rien n'attend : le premier lot d'une autre langue.
		expect((await nextBrowserBatch(ctx, SITE, 'it')).batch).toMatchObject({ type: 'page', id: 'pg1', target: 'en' });
	});

	it('ne redonne ni un texte corrigé à la main ni un texte déjà écarté, sans sortir le contenu de la file', async () => {
		const { db, ctx, queue, owner } = setup();
		await queue('page', 'pg1');
		await writeTranslations(db, owner('page', 'pg1'), 'en', [{ key: 'f:title', value: 'About', sourceHash: 'ancienne-empreinte', origin: 'human', reviewed: true }]);
		const first = await nextBrowserBatch(ctx, SITE);
		expect(first.batch?.items.map((item) => item.key)).toEqual(['b:h.text']);
		const tried = new Set([browserRef({ type: 'page', id: 'pg1' }, 'en', 'b:h.text')]);
		const second = await nextBrowserBatch(ctx, SITE, undefined, tried);
		expect(second.batch).toMatchObject({ id: 'pg1', target: 'de' });
		tried.add(browserRef({ type: 'page', id: 'pg1' }, 'de', 'f:title')).add(browserRef({ type: 'page', id: 'pg1' }, 'de', 'b:h.text'));
		expect(await nextBrowserBatch(ctx, SITE, undefined, tried)).toEqual({ batch: null, waiting: 1 });
		expect(await listQueue(db, SITE)).toHaveLength(1);
	});

	it('sort de la file un contenu dépublié ou exclu, sans le donner', async () => {
		const { db, run, ctx, queue } = setup();
		await queue('page', 'pg1');
		await queue('post', 'p1');
		run(`UPDATE pages SET status = 'draft' WHERE id = 'pg1'`);
		run(`INSERT INTO translation_settings (site_id, provider, excluded) VALUES ('${SITE}', 'off', '["post:p1"]')`);
		expect(await nextBrowserBatch(ctx, SITE)).toEqual({ batch: null, waiting: 0 });
		expect(await listQueue(db, SITE)).toHaveLength(0);
	});

	it('ne donne rien du site voisin', async () => {
		const { run, ctx, db } = setup();
		run(`INSERT INTO sites (id, user_id, name, slug, settings) VALUES ('site-bbb2', 'u2', 'Voisin', 'voisin', '{"language":"fr","languages":["en"]}')`);
		run(`INSERT INTO pages (id, site_id, title, slug, content, status) VALUES ('pgx', 'site-bbb2', 'Secret', 'secret', '{"blocks":[]}', 'published')`);
		await enqueue(db, { siteId: 'site-bbb2', type: 'page', id: 'pgx' }, ctx.now());
		expect(await nextBrowserBatch(ctx, SITE)).toEqual({ batch: null, waiting: 0 });
		expect(await saveBrowserResult(ctx, SITE, { type: 'page', id: 'pgx', lang: 'en', items: [{ key: 'f:title', hash: textHash('Secret'), value: 'Leak' }] })).toEqual({ stored: 0, rejected: [], skipped: 1 });
		expect((await readTranslations(db, { siteId: 'site-bbb2', type: 'page', id: 'pgx' }, 'en')).size).toBe(0);
	});
});

describe('résultat rendu par le navigateur', () => {
	const title = { key: 'f:title', hash: textHash('À propos') };

	it('range la traduction avec l’origine machine, nettoyée, et propose l’adresse traduite', async () => {
		const { db, ctx, owner } = setup();
		const report = await saveBrowserResult(ctx, SITE, { type: 'page', id: 'pg1', lang: 'en', items: [{ ...title, value: '  About\r\nus  ' }] });
		expect(report).toEqual({ stored: 1, rejected: [], skipped: 0 });
		expect((await readTranslations(db, owner('page', 'pg1'), 'en')).get('f:title')).toEqual({ key: 'f:title', value: 'About\nus', sourceHash: title.hash, origin: 'machine', reviewed: false });
		expect((await readSlugs(db, SITE, 'page', 'en')).get('pg1')).toBe('about-us');
	});

	it('n’écrase jamais un texte saisi à la main, ni une traduction à jour déjà relue', async () => {
		const { db, ctx, owner } = setup();
		await writeTranslations(db, owner('page', 'pg1'), 'en', [
			{ key: 'f:title', value: 'About the gallery', sourceHash: 'ancienne-empreinte', origin: 'human', reviewed: true },
			{ key: 'b:h.text', value: 'Welcome', sourceHash: textHash('Bienvenue'), origin: 'machine', reviewed: true }
		]);
		const report = await saveBrowserResult(ctx, SITE, {
			type: 'page',
			id: 'pg1',
			lang: 'en',
			items: [{ ...title, value: 'About' }, { key: 'b:h.text', hash: textHash('Bienvenue'), value: 'Hello' }]
		});
		expect(report).toEqual({ stored: 0, rejected: [], skipped: 2 });
		const stored = await readTranslations(db, owner('page', 'pg1'), 'en');
		expect(stored.get('f:title')).toMatchObject({ value: 'About the gallery', origin: 'human' });
		expect(stored.get('b:h.text')).toMatchObject({ value: 'Welcome', reviewed: true });
	});

	it('ignore un texte inconnu, en double, ou dont l’original a changé depuis l’envoi du lot', async () => {
		const { db, ctx, owner } = setup();
		const report = await saveBrowserResult(ctx, SITE, {
			type: 'page',
			id: 'pg1',
			lang: 'en',
			items: [{ key: 'f:title', hash: 'empreinte-perimee', value: 'Old' }, { key: 'b:inconnu.text', hash: 'x', value: 'Ghost' }, { ...title, value: 'About' }, { ...title, value: 'Twice' }]
		});
		expect(report).toEqual({ stored: 1, rejected: [], skipped: 3 });
		expect([...(await readTranslations(db, owner('page', 'pg1'), 'en')).values()].map((entry) => entry.value)).toEqual(['About']);
	});

	it('écarte une traduction vide, démesurée ou aux repères faux, et le note sur le contenu en file', async () => {
		const { db, ctx, owner, queue } = setup();
		await queue('post', 'p1');
		const marked = { key: 'd:0', hash: textHash(MARKED) };
		const postTitle = { key: 'f:title', hash: textHash('Vernissage') };
		expect(await saveBrowserResult(ctx, SITE, { type: 'post', id: 'p1', lang: 'en', items: [{ ...marked, value: 'Come <b>in numbers</b>' }, { ...postTitle, value: null }] })).toEqual({ stored: 0, rejected: ['d:0', 'f:title'], skipped: 0 });
		expect(await saveBrowserResult(ctx, SITE, { type: 'post', id: 'p1', lang: 'en', items: [{ ...marked, value: 'Come in numbers' }, { ...postTitle, value: 'x'.repeat(500) }] })).toEqual({ stored: 0, rejected: ['d:0', 'f:title'], skipped: 0 });
		expect((await readTranslations(db, owner('post', 'p1'), 'en')).size).toBe(0);
		expect((await listQueue(db, SITE))[0]).toMatchObject({ attempts: 2, lastError: 'rejected:2' });
		expect(await saveBrowserResult(ctx, SITE, { type: 'post', id: 'p1', lang: 'en', items: [{ ...marked, value: 'Come <1>in numbers</1>' }] })).toEqual({ stored: 1, rejected: [], skipped: 0 });
	});

	it('n’écrit rien dans une langue que le site n’a pas, ni pour un contenu exclu', async () => {
		const { db, run, ctx, owner } = setup();
		expect(await saveBrowserResult(ctx, SITE, { type: 'page', id: 'pg1', lang: 'it', items: [{ ...title, value: 'Chi siamo' }] })).toEqual({ stored: 0, rejected: [], skipped: 1 });
		run(`INSERT INTO translation_settings (site_id, provider, excluded) VALUES ('${SITE}', 'off', '["page:pg1"]')`);
		expect(await saveBrowserResult(ctx, SITE, { type: 'page', id: 'pg1', lang: 'en', items: [{ ...title, value: 'About' }] })).toEqual({ stored: 0, rejected: [], skipped: 1 });
		expect((await readTranslations(db, owner('page', 'pg1'), 'en')).size).toBe(0);
		expect((await readTranslations(db, owner('page', 'pg1'), 'it')).size).toBe(0);
	});
});

describe('entrées des deux routes', () => {
	it('valide la demande de lot', () => {
		expect(parseBrowserBatchRequest({})).toEqual({ prefer: undefined, tried: new Set() });
		expect(parseBrowserBatchRequest({ prefer: 'pt-BR', tried: ['page:pg1:en:f:title'] })).toEqual({ prefer: 'pt-BR', tried: new Set(['page:pg1:en:f:title']) });
		for (const body of [null, 'x', [], { prefer: 3 }, { prefer: "en'; DROP" }, { tried: 'x' }, { tried: [1] }, { tried: Array.from({ length: 401 }, () => 'a') }, { tried: ['x'.repeat(501)] }]) {
			expect(parseBrowserBatchRequest(body), JSON.stringify(body)).toBeNull();
		}
	});

	it('valide le résultat champ par champ', () => {
		const good = { type: 'page', id: 'pg1', lang: 'en', items: [{ key: 'f:title', hash: 'abc', value: 'About' }, { key: 'b:h.text', hash: 'def', value: null }] };
		expect(parseBrowserResult({ ...good, extra: 'ignoré' })).toEqual(good);
		const item = good.items[0];
		for (const body of [
			null,
			{ ...good, type: 'user' },
			{ ...good, type: 'constructor' },
			{ ...good, id: '../x' },
			{ ...good, id: '' },
			{ ...good, lang: 'english!' },
			{ ...good, items: [] },
			{ ...good, items: 'x' },
			{ ...good, items: Array.from({ length: 41 }, () => item) },
			{ ...good, items: [{ ...item, key: '' }] },
			{ ...good, items: [{ ...item, hash: 5 }] },
			{ ...good, items: [{ ...item, value: 5 }] },
			{ ...good, items: [{ ...item, value: 'x'.repeat(60_001) }] },
			{ ...good, items: [null] }
		]) {
			expect(parseBrowserResult(body), JSON.stringify(body).slice(0, 80)).toBeNull();
		}
	});
});
