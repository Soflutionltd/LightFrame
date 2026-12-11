import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { memoryD1 } from '../../../test/memory-d1';
import { textHash } from '#lib/content-i18n/strings.js';
import { runQueue, splitLong, translateOwner, type EngineContext } from './engine';
import { googleProvider, lingojetServerProvider, myMemoryProvider, ProviderError, workersAiAccountUsage, workersAiProvider, type Provider, type TranslateBatch } from './providers';
import { getTranslationSettings, googleKeyOf, saveTranslationSettings, TranslationSettingsError } from './settings';
import { enqueue, readSlugs, readTranslations, usageOf, writeSlug, writeTranslations } from './store';

const SECRET = 'un-secret-d-instance-assez-long-pour-les-tests';
const wide = () => ({ deadline: Date.now() + 60_000 });

/** Moteur de test : préfixe chaque texte par la langue, garde les repères. */
function fakeProvider(overrides: Partial<Provider> = {}): Provider & { calls: TranslateBatch[] } {
	const calls: TranslateBatch[] = [];
	return {
		id: 'workers-ai',
		scope: 'test',
		period: (now) => now.toISOString().slice(0, 10),
		cap: 1_000_000,
		estimate: (texts) => texts.reduce((sum, text) => sum + text.length, 0),
		maxBatch: { texts: 10, chars: 10_000 },
		maxText: 10_000,
		keepsMarks: true,
		async translate(batch) {
			calls.push(batch);
			return { texts: batch.texts.map((text) => (batch.format === 'marked' ? text.replace(/^([^<]*)/, `${batch.target}:$1`) : `${batch.target}:${text}`)), units: batch.texts.join('').length };
		},
		calls,
		...overrides
	} as Provider & { calls: TranslateBatch[] };
}

/** Mise en file avant le départ de l'horloge des tests : jamais « encore en cours de saisie », quelle que soit l'heure réelle. */
const QUEUED_AT = new Date('2026-11-18T09:00:00Z');

function setup(provider: Provider | null = fakeProvider()) {
	const db = memoryD1(readdirSync('migrations').filter((file) => file.endsWith('.sql')).sort());
	const run = (sql: string, ...values: (string | number | null)[]) => db.raw.prepare(sql).run(...values);
	run(`INSERT INTO sites (id, user_id, name, slug, settings) VALUES ('site-aaa1', 'u1', 'Galerie', 'galerie', '{"language":"fr","languages":["en","de"],"tagline":"Art contemporain"}')`);
	const content = JSON.stringify({ blocks: [{ id: 'h', component: 'Heading', props: { text: 'Bienvenue' }, styles: {} }, { id: 'sp', component: 'Spacer', props: { height: '40px' }, styles: {} }] });
	run(`INSERT INTO pages (id, site_id, title, slug, content, published_content, status) VALUES ('pg1', 'site-aaa1', 'À propos', 'a-propos', ?, ?, 'published')`, content, content);
	run(`INSERT INTO pages (id, site_id, title, slug, content, status) VALUES ('pg2', 'site-aaa1', 'Brouillon', 'brouillon', '{"blocks":[]}', 'draft')`);
	run(`INSERT INTO posts (id, site_id, title, slug, status, content_doc) VALUES ('p1', 'site-aaa1', 'Vernissage', 'vernissage', 'published', ?)`, JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Venez ' }, { type: 'text', text: 'nombreux', marks: [{ type: 'bold' }] }] }] }));
	let clock = Date.parse('2026-11-18T10:00:00Z');
	const ctx: EngineContext = { db, provider: async () => provider, now: () => new Date((clock += 1000)) };
	const owner = (type: 'page' | 'post' | 'menu' | 'site', id: string) => ({ siteId: 'site-aaa1', type, id });
	return { db, run, ctx, owner };
}

describe('traduction d’un contenu publié', () => {
	it('traduit textes et titre dans chaque langue secondaire, propose l’adresse traduite', async () => {
		const { ctx, db, owner } = setup();
		expect(await translateOwner(ctx, { type: 'page', id: 'pg1' }, wide())).toEqual({ done: true, translated: 4, rejected: 0 });
		const en = await readTranslations(db, owner('page', 'pg1'), 'en');
		expect([...en.values()].map((entry) => [entry.key, entry.value, entry.origin]).sort()).toEqual([
			['b:h.text', 'en:Bienvenue', 'machine'],
			['f:title', 'en:À propos', 'machine']
		]);
		expect((await readSlugs(db, 'site-aaa1', 'page', 'de')).get('pg1')).toBe('de-a-propos');
		const german = fakeProvider({ async translate(batch) { return { texts: batch.texts.map(() => 'Über uns'), units: 1 }; } });
		const other = setup(german);
		await translateOwner(other.ctx, { type: 'page', id: 'pg1' }, wide());
		expect((await readSlugs(other.db, 'site-aaa1', 'page', 'de')).get('pg1')).toBe('ueber-uns');
		expect((await readSlugs(other.db, 'site-aaa1', 'page', 'en')).get('pg1')).toBe('uber-uns');
	});

	it('envoie les textes simples d’une langue en un seul appel', async () => {
		const provider = fakeProvider();
		const { ctx } = setup(provider);
		await translateOwner(ctx, { type: 'page', id: 'pg1' }, wide());
		expect(provider.calls.map((call) => [call.target, call.texts.length])).toEqual([
			['en', 2],
			['de', 2]
		]);
	});

	it('signale une réponse écartée et réessaie, sans dépasser cinq essais', async () => {
		let calls = 0;
		const empty = fakeProvider({ async translate(batch) { calls += 1; return { texts: batch.texts.map(() => ''), units: 1 }; } });
		const { ctx, db, owner } = setup(empty);
		await enqueue(db, owner('page', 'pg1'), QUEUED_AT);
		for (let turn = 0; turn < 7; turn += 1) await runQueue(ctx, wide());
		expect({ ...(db.raw.prepare('SELECT attempts, last_error FROM translation_queue').get() as object) }).toEqual({ attempts: 5, last_error: 'rejected:4' });
		expect(calls).toBe(10);
	});

	it('ne retraduit que ce qui a changé et ne touche jamais une correction humaine', async () => {
		const provider = fakeProvider();
		const { ctx, db, run, owner } = setup(provider);
		await translateOwner(ctx, { type: 'page', id: 'pg1' }, wide());
		await writeTranslations(db, owner('page', 'pg1'), 'en', [{ key: 'f:title', value: 'About us', sourceHash: textHash('À propos'), origin: 'human', reviewed: true }]);
		provider.calls.length = 0;
		const changed = JSON.stringify({ blocks: [{ id: 'h', component: 'Heading', props: { text: 'Bonjour' }, styles: {} }] });
		run(`UPDATE pages SET title = 'Qui sommes-nous', published_content = ? WHERE id = 'pg1'`, changed);
		await translateOwner(ctx, { type: 'page', id: 'pg1' }, wide());
		expect(provider.calls.flatMap((call) => call.texts)).toEqual(['Bonjour', 'Qui sommes-nous', 'Bonjour']);
		const en = await readTranslations(db, owner('page', 'pg1'), 'en');
		expect(en.get('f:title')).toMatchObject({ value: 'About us', origin: 'human' });
		expect(en.get('b:h.text')?.value).toBe('en:Bonjour');
	});

	it('ne traduit ni un brouillon, ni un contenu exclu, ni un site sans langue secondaire', async () => {
		const { ctx, run } = setup();
		expect(await translateOwner(ctx, { type: 'page', id: 'pg2' }, wide())).toEqual({ done: true, translated: 0, rejected: 0 });
		run(`INSERT INTO translation_settings (site_id, excluded) VALUES ('site-aaa1', '["page:pg1"]')`);
		expect(await translateOwner(ctx, { type: 'page', id: 'pg1' }, wide())).toEqual({ done: true, translated: 0, rejected: 0 });
		run(`UPDATE sites SET settings = '{"language":"fr"}'`);
		expect(await translateOwner(ctx, { type: 'post', id: 'p1' }, wide())).toEqual({ done: true, translated: 0, rejected: 0 });
	});

	it('garde la mise en forme d’un article, même avec un moteur qui ne la comprend pas', async () => {
		const plainOnly = fakeProvider({ keepsMarks: false });
		const { ctx, db, owner } = setup(plainOnly);
		await translateOwner(ctx, { type: 'post', id: 'p1' }, wide());
		expect((await readTranslations(db, owner('post', 'p1'), 'en')).get('d:0')?.value).toBe('en:Venez <1>en:nombreux</1>');
		expect(plainOnly.calls.every((call) => call.format === 'plain')).toBe(true);
	});

	it('écarte une réponse aux repères faux et retombe sur la traduction morceau par morceau', async () => {
		const sloppy = fakeProvider({
			async translate(batch) {
				return { texts: batch.texts.map((text) => (batch.format === 'marked' ? 'Come <b>in numbers</b>' : `x:${text}`)), units: 1 };
			}
		});
		const { ctx, db, owner } = setup(sloppy);
		await translateOwner(ctx, { type: 'post', id: 'p1' }, wide());
		expect((await readTranslations(db, owner('post', 'p1'), 'en')).get('d:0')?.value).toBe('x:Venez <1>x:nombreux</1>');
	});

	it('n’attribue pas une adresse déjà prise, et respecte celle choisie à la main', async () => {
		const { ctx, db, run, owner } = setup();
		const content = JSON.stringify({ blocks: [] });
		run(`INSERT INTO pages (id, site_id, title, slug, content, published_content, status) VALUES ('pg3', 'site-aaa1', 'À propos', 'a-propos-2', ?, ?, 'published')`, content, content);
		await writeSlug(db, { ...owner('page', 'pg3'), type: 'page' }, 'en', 'about', 'human');
		await translateOwner(ctx, { type: 'page', id: 'pg1' }, wide());
		await translateOwner(ctx, { type: 'page', id: 'pg3' }, wide());
		const slugs = await readSlugs(db, 'site-aaa1', 'page', 'en');
		expect(slugs.get('pg1')).toBe('en-a-propos');
		expect(slugs.get('pg3')).toBe('about');
	});
});

describe('file et offre gratuite', () => {
	it('vide la file et s’arrête au plafond, puis reprend à la période suivante', async () => {
		const capped = fakeProvider({ cap: 30 });
		const { ctx, db, owner } = setup(capped);
		await enqueue(db, owner('page', 'pg1'), QUEUED_AT);
		await enqueue(db, owner('post', 'p1'), QUEUED_AT);
		const first = await runQueue(ctx, wide());
		expect(first.capped).toEqual(['workers-ai']);
		expect(first.waiting).toBeGreaterThan(0);
		expect(await usageOf(db, 'test', '2026-11-18')).toBeLessThanOrEqual(30);
		// Chaque jour reprend là où le plafond a arrêté la veille, sans dépasser le plafond du jour.
		for (let dayOffset = 1; dayOffset <= 6; dayOffset += 1) {
			const date = new Date(Date.parse('2026-11-18T10:00:00Z') + dayOffset * 86_400_000);
			const next: EngineContext = { ...ctx, now: () => date };
			await runQueue(next, wide());
			expect(await usageOf(db, 'test', date.toISOString().slice(0, 10))).toBeLessThanOrEqual(30);
		}
		expect((db.raw.prepare('SELECT COUNT(*) AS n FROM translation_queue').get() as { n: number }).n).toBe(0);
	});

	it('s’arrête sur la consommation de tout le compte, et sans envoi si elle est illisible', async () => {
		const shared = fakeProvider({ cap: 30, accountUsage: async () => 25 });
		const { ctx, db, owner } = setup(shared);
		await enqueue(db, owner('page', 'pg1'), QUEUED_AT);
		const report = await runQueue(ctx, wide());
		// Les autres sites du compte ont déjà pris 25 sur 30 : le premier envoi dépasserait.
		expect(report.capped).toEqual(['workers-ai']);
		expect(shared.calls).toHaveLength(0);
		expect(await usageOf(db, 'test', '2026-11-18')).toBe(0);

		const unreadable = fakeProvider({
			accountUsage: async () => {
				throw new ProviderError('workers-ai', 'mesure du compte : HTTP 403', true);
			}
		});
		const second = setup(unreadable);
		await enqueue(second.db, second.owner('page', 'pg1'), QUEUED_AT);
		expect((await runQueue(second.ctx, wide())).capped).toEqual(['workers-ai']);
		expect(unreadable.calls).toHaveLength(0);

		// Mesure du compte en retard (0) : le compteur de l'instance garde la main.
		const late = fakeProvider({ cap: 30, accountUsage: async () => 0 });
		const third = setup(late);
		await enqueue(third.db, third.owner('page', 'pg1'), QUEUED_AT);
		await enqueue(third.db, third.owner('post', 'p1'), QUEUED_AT);
		await runQueue(third.ctx, wide());
		expect(await usageOf(third.db, 'test', '2026-11-18')).toBeLessThanOrEqual(30);
	});

	it('s’arrête quand le moteur annonce lui-même son quota épuisé', async () => {
		const exhausted = fakeProvider({
			async translate() {
				throw new ProviderError('mymemory', 'quota épuisé', true);
			}
		});
		const { ctx, db, owner } = setup(exhausted);
		await enqueue(db, owner('page', 'pg1'), QUEUED_AT);
		expect(await runQueue(ctx, wide())).toMatchObject({ errors: 0, waiting: 1 });
		expect((db.raw.prepare('SELECT COUNT(*) AS n FROM translation_queue').get() as { n: number }).n).toBe(1);
	});

	it('note une panne du moteur sans bloquer les autres contenus', async () => {
		let calls = 0;
		const flaky = fakeProvider({
			async translate(batch) {
				calls += 1;
				if (batch.texts.includes('Bienvenue')) throw new Error('réseau coupé');
				return { texts: batch.texts.map((text) => `ok:${text}`), units: 1 };
			},
			maxBatch: { texts: 1, chars: 10_000 }
		});
		const { ctx, db, owner } = setup(flaky);
		await enqueue(db, owner('page', 'pg1'), QUEUED_AT);
		await enqueue(db, owner('post', 'p1'), QUEUED_AT);
		const report = await runQueue(ctx, wide());
		expect(report.errors).toBe(1);
		expect(db.raw.prepare('SELECT owner_id, last_error FROM translation_queue').all().map((row) => ({ ...(row as object) }))).toEqual([{ owner_id: 'pg1', last_error: 'réseau coupé' }]);
		expect((await readTranslations(db, owner('post', 'p1'), 'de')).size).toBeGreaterThan(0);
		expect(calls).toBeGreaterThan(1);
	});

	it('découpe un texte trop long aux fins de phrase', () => {
		const text = 'Une phrase. '.repeat(100);
		const parts = splitLong(text, 450);
		expect(parts.every((part) => part.length <= 450)).toBe(true);
		expect(parts.join('')).toBe(text);
		expect(splitLong('x'.repeat(1000), 450).join('')).toBe('x'.repeat(1000));
	});
});

describe('moteurs', () => {
	it('Workers AI : envoie la liste, lit la réponse et compte les neurones', async () => {
		const seen: unknown[] = [];
		const provider = workersAiProvider({
			async run(_model, input) {
				seen.push(input);
				return { choices: [{ message: { content: '{"t":["Welcome","<1>Hi</1>"]}' } }], usage: { prompt_tokens: 1000, completion_tokens: 100 } };
			}
		});
		const result = await provider.translate({ texts: ['Bienvenue', '<1>Salut</1>'], format: 'marked', source: 'fr', target: 'en' });
		expect(result.texts).toEqual(['Welcome', '<1>Hi</1>']);
		expect(result.units).toBeCloseTo(1000 * 0.009091 + 100 * 0.027273, 3);
		expect(JSON.stringify(seen[0])).toContain('numbered markers');
		await expect(
			workersAiProvider({ run: async () => ({ choices: [{ message: { content: '{"t":["seul"]}' } }] }) }).translate({ texts: ['a', 'b'], format: 'plain', source: 'fr', target: 'en' })
		).rejects.toBeInstanceOf(ProviderError);
	});

	it('Workers AI : lit la consommation du compte chez Cloudflare, la garde 30 s, refuse une réponse douteuse', async () => {
		const requests: Request[] = [];
		let neurons: unknown = 4321.5;
		const reader = workersAiAccountUsage('compte-123', 'jeton-de-test', (async (input: RequestInfo | URL, init?: RequestInit) => {
			const request = new Request(input, init);
			requests.push(request);
			return Response.json({ data: { viewer: { accounts: [{ aiInferenceAdaptiveGroups: neurons === null ? [] : [{ sum: { totalNeurons: neurons } }] }] } }, errors: null });
		}) as typeof fetch);
		expect(await reader('2026-12-04')).toBe(4321.5);
		expect(await reader('2026-12-04')).toBe(4321.5);
		expect(requests).toHaveLength(1);
		expect(requests[0].headers.get('authorization')).toBe('Bearer jeton-de-test');
		const body = (await requests[0].json()) as { variables: { account: string; day: string } };
		expect(body.variables).toEqual({ account: 'compte-123', day: '2026-12-04' });
		neurons = null;
		expect(await reader('2026-12-05')).toBe(0);
		neurons = 'beaucoup';
		await expect(reader('2026-12-06')).rejects.toMatchObject({ quota: true });
		const refused = workersAiAccountUsage('compte-123', 'jeton-de-test', (async () => Response.json({ data: null, errors: [{ message: 'not authorized' }] })) as typeof fetch);
		await expect(refused('2026-12-04')).rejects.toBeInstanceOf(ProviderError);
		const down = workersAiAccountUsage('compte-123', 'jeton-de-test', (async () => new Response('', { status: 403 })) as typeof fetch);
		await expect(down('2026-12-04')).rejects.toMatchObject({ detail: 'mesure du compte : HTTP 403' });
	});

	it('Google : clé en en-tête, repères convertis aller et retour, quota reconnu', async () => {
		const requests: Request[] = [];
		const provider = googleProvider('cle-de-test-assez-longue-123', (async (input: RequestInfo | URL, init?: RequestInit) => {
			const request = new Request(input, init);
			requests.push(request);
			const body = (await request.clone().json()) as { q: string[] };
			return Response.json({ data: { translations: body.q.map((text) => ({ translatedText: text.replace('Venez', 'Come').replace('nombreux', 'in numbers').replace("l'", '&#39;') })) } });
		}) as typeof fetch);
		const result = await provider.translate({ texts: ['Venez <1>nombreux</1><br/>a &lt; b'], format: 'marked', source: 'fr', target: 'en' });
		expect(result.texts).toEqual(['Come <1>in numbers</1><br/>a &lt; b']);
		expect(requests[0].headers.get('x-goog-api-key')).toBe('cle-de-test-assez-longue-123');
		expect(requests[0].url).not.toContain('cle-de-test');
		const refused = googleProvider('cle-de-test-assez-longue-123', (async () => Response.json({ error: { message: 'secret', errors: [{ reason: 'keyInvalid' }] } }, { status: 400 })) as typeof fetch);
		await expect(refused.translate({ texts: ['a'], format: 'plain', source: 'fr', target: 'en' })).rejects.toMatchObject({ quota: false, detail: 'HTTP 400 keyInvalid' });
		const limited = googleProvider('cle-de-test-assez-longue-123', (async () => Response.json({ error: { errors: [{ reason: 'dailyLimitExceeded' }] } }, { status: 403 })) as typeof fetch);
		await expect(limited.translate({ texts: ['a'], format: 'plain', source: 'fr', target: 'en' })).rejects.toMatchObject({ quota: true });
	});

	it('MyMemory : un texte par appel, adresse transmise, quota reconnu', async () => {
		const urls: string[] = [];
		const provider = myMemoryProvider('contact@exemple.test', (async (input: RequestInfo | URL) => {
			urls.push(String(input));
			return Response.json({ responseStatus: 200, responseData: { translatedText: 'Hello &amp; welcome' } });
		}) as typeof fetch);
		expect(provider.cap).toBe(45_000);
		expect((await provider.translate({ texts: ['Bonjour', 'Salut'], format: 'plain', source: 'fr', target: 'en' })).texts).toEqual(['Hello & welcome', 'Hello & welcome']);
		expect(urls).toHaveLength(2);
		expect(urls[0]).toContain('langpair=fr%7Cen');
		expect(urls[0]).toContain('de=contact%40exemple.test');
		expect(myMemoryProvider('').cap).toBe(4_500);
		const done = myMemoryProvider('', (async () => Response.json({ responseStatus: 403, quotaFinished: true })) as typeof fetch);
		await expect(done.translate({ texts: ['a'], format: 'plain', source: 'fr', target: 'en' })).rejects.toMatchObject({ quota: true });
	});

	it('Lingojet serveur : envoie le format, les repères, l’identifiant du site et reconnaît le quota 429', async () => {
		let seenUrl = '';
		let seenHeaders: Record<string, string> = {};
		let seenBody: Record<string, unknown> = {};
		const provider = lingojetServerProvider(
			{ url: 'https://translate.example.test/', token: 'prio-token', siteId: 'site-aaa1' },
			(async (input: RequestInfo | URL, init?: RequestInit) => {
				seenUrl = String(input);
				seenHeaders = (init?.headers ?? {}) as Record<string, string>;
				seenBody = JSON.parse(String(init?.body ?? '{}'));
				return Response.json({ translations: ['Home', 'Click <1>here</1>'] });
			}) as typeof fetch
		);
		expect(provider.id).toBe('lingojet-server');
		expect(provider.keepsMarks).toBe(true);
		const out = await provider.translate({ texts: ['Accueil', 'Cliquez <1>ici</1>'], format: 'marked', source: 'fr', target: 'en' });
		expect(out.texts).toEqual(['Home', 'Click <1>here</1>']);
		expect(seenUrl).toBe('https://translate.example.test/v1/translate');
		expect(seenHeaders['x-lightframe-site']).toBe('site-aaa1');
		expect(seenHeaders.authorization).toBe('Bearer prio-token');
		expect(seenBody).toEqual({ source: 'fr', target: 'en', format: 'marked', texts: ['Accueil', 'Cliquez <1>ici</1>'] });

		const limited = lingojetServerProvider(
			{ siteId: 'site-aaa1' },
			(async () => Response.json({ error: 'daily character quota exceeded' }, { status: 429 })) as typeof fetch
		);
		await expect(limited.translate({ texts: ['a'], format: 'plain', source: 'fr', target: 'en' })).rejects.toMatchObject({
			provider: 'lingojet-server',
			quota: true
		});
	});
});

describe('réglages de la traduction', () => {
	it('chiffre la clé Google, ne la rend pas, refuse Google sans clé', async () => {
		const { db } = setup();
		await expect(saveTranslationSettings(db, 'site-aaa1', { provider: 'google', googleKey: '', removeGoogleKey: false, myMemoryEmail: '', excluded: [] }, SECRET)).rejects.toBeInstanceOf(TranslationSettingsError);
		await saveTranslationSettings(db, 'site-aaa1', { provider: 'google', googleKey: 'AIzaCleDeTestAssezLongue123', removeGoogleKey: false, myMemoryEmail: ' A@Exemple.test ', excluded: ['page:pg1', 'nimporte'] }, SECRET);
		const stored = db.raw.prepare('SELECT google_key FROM translation_settings').get() as { google_key: string };
		expect(stored.google_key).not.toContain('AIza');
		expect(await getTranslationSettings(db, 'site-aaa1')).toEqual({ provider: 'google', hasGoogleKey: true, myMemoryEmail: 'a@exemple.test', excluded: ['page:pg1'] });
		expect(await googleKeyOf(db, 'site-aaa1', SECRET)).toBe('AIzaCleDeTestAssezLongue123');
		await saveTranslationSettings(db, 'site-aaa1', { provider: 'auto', googleKey: '', removeGoogleKey: true, myMemoryEmail: '', excluded: [] }, SECRET);
		expect(await googleKeyOf(db, 'site-aaa1', SECRET)).toBeNull();
	});
});

describe('relecture dans l’administration', () => {
	it('enregistre une correction, la protège de la machine et refuse des repères cassés', async () => {
		const { approveAll, ownerDetail, ownerProgress, saveHumanSlug, saveHumanTranslations } = await import('./admin');
		const { ctx, db, owner } = setup();
		await translateOwner(ctx, { type: 'post', id: 'p1' }, wide());
		const post = owner('post', 'p1');
		const before = await ownerDetail(db, post, 'en');
		expect(before?.rows.map((row) => row.state)).toEqual(['machine', 'machine']);
		await expect(saveHumanTranslations(db, post, 'en', { 'd:0': 'Come <b>along</b>' })).rejects.toMatchObject({ code: 'marks' });
		await expect(saveHumanTranslations(db, post, 'en', { 'f:inconnu': 'x' })).rejects.toMatchObject({ code: 'unknown_text' });
		await saveHumanTranslations(db, post, 'en', { 'd:0': 'Come <1>along</1>', 'f:title': 'Opening night' });
		await saveHumanSlug(db, { ...post, type: 'post' }, 'en', 'Opening Night!');
		await translateOwner(ctx, { type: 'post', id: 'p1' }, wide());
		const after = await ownerDetail(db, post, 'en');
		expect(after?.rows.map((row) => [row.key, row.value, row.state])).toEqual([
			['f:title', 'Opening night', 'human'],
			['d:0', 'Come <1>along</1>', 'human']
		]);
		expect(after?.slug).toEqual({ original: 'vernissage', translated: 'opening-night' });
		await approveAll(db, post, 'de');
		expect((await ownerProgress(db, post, ['de']))?.progress.de).toEqual({ total: 2, current: 2, reviewed: 2, outdated: 0 });
		await saveHumanTranslations(db, post, 'en', { 'd:0': '' });
		expect((await ownerDetail(db, post, 'en'))?.rows[1].state).toBe('missing');
	});
});
