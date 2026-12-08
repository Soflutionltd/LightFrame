import { describe, expect, it } from 'vitest';
import type { Translator, TranslatorOptions } from 'lingojet';
import { LINGOJET_MODELS_URL, runBrowserQueue, translateItems, type BatchItem, type LingojetEngine, type RunState } from './lingojet-browser';

const item = (key: string, text: string, format: BatchItem['format'] = 'plain'): BatchItem => ({ key, text, format, hash: `h-${key}` });

/** Moteur de test : préfixe chaque texte par la langue cible ; `html` décide de ce que devient un fragment HTML. */
function fakeTranslator(to: string, html: (fragment: string) => string = (fragment) => fragment.replace(/^([^<]*)/, `${to}:$1`)) {
	const calls = { texts: [] as string[][], html: [] as string[][], disposed: 0 };
	const translator: Translator = {
		from: 'fr',
		to,
		pivot: null,
		kernel: 'test',
		translate: async (text) => `${to}:${text}`,
		translateTexts: async (texts) => {
			calls.texts.push(texts);
			return texts.map((text) => `${to}:${text}`);
		},
		translateHtml: async (fragments) => {
			calls.html.push(fragments);
			return fragments.map(html);
		},
		rules: async () => ({}),
		dispose: () => {
			calls.disposed += 1;
		}
	};
	return { translator, calls };
}

describe('traduction d’un lot dans le navigateur', () => {
	it('traduit les textes simples ensemble et garde les repères des textes mis en forme', async () => {
		const { translator, calls } = fakeTranslator('en');
		const values = await translateItems(translator, [item('a', 'Bonjour'), item('b', 'Venez <1>nombreux</1> &amp; tôt<br/>ici', 'marked'), item('c', 'Merci')]);
		expect(values).toEqual(['en:Bonjour', 'en:Venez <1>nombreux</1> &amp; tôt<br/>ici', 'en:Merci']);
		expect(calls.texts).toEqual([['Bonjour', 'Merci']]);
		expect(calls.html).toEqual([['Venez <span data-lf="1">nombreux</span> &amp; tôt<br>ici']]);
	});

	it('retraduit morceau par morceau quand le moteur perd un repère', async () => {
		const { translator, calls } = fakeTranslator('en', () => 'Come in numbers');
		const values = await translateItems(translator, [item('b', 'Venez <1>nombreux</1> A&amp;B !', 'marked')]);
		expect(values).toEqual(['en:Venez <1>en:nombreux</1> en:A&amp;B !']);
		// Les morceaux sont donnés au moteur sans séquences HTML, et sans leurs espaces de bord.
		expect(calls.texts).toEqual([['Venez', 'nombreux', 'A&B !']]);
	});

	it('rend null pour une traduction vide', async () => {
		const { translator } = fakeTranslator('en');
		translator.translateTexts = async (texts) => texts.map(() => '  ');
		expect(await translateItems(translator, [item('a', 'Bonjour')])).toEqual([null]);
	});
});

interface Call {
	route: string;
	body: Record<string, unknown>;
}

/** Serveur de test : rend les lots donnés dans l'ordre, puis une file vide. */
function fakeServer(batches: unknown[], result: (body: Record<string, unknown>) => unknown = (body) => ({ stored: (body.items as unknown[]).length, rejected: [], skipped: 0 })) {
	const calls: Call[] = [];
	const fetcher = (async (url: RequestInfo | URL, init?: RequestInit) => {
		init?.signal?.throwIfAborted();
		const route = String(url).split('/').pop() ?? '';
		const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
		calls.push({ route, body });
		if (route === 'browser-batch') return Response.json({ batch: batches.shift() ?? null, waiting: batches.length });
		return Response.json(result(body));
	}) as typeof fetch;
	return { calls, fetcher };
}

function fakeEngine(supported = true) {
	const created: Array<{ options: TranslatorOptions; calls: ReturnType<typeof fakeTranslator>['calls'] }> = [];
	const engine: LingojetEngine = {
		supported: () => supported,
		createTranslator: async (options) => {
			const { translator, calls } = fakeTranslator(options.to);
			created.push({ options, calls });
			options.onProgress?.({ file: 'model.bin', index: 1, count: 2, loaded: 50, total: 200 });
			return translator;
		}
	};
	return { engine, created };
}

const batch = (id: string, target: string, items: BatchItem[]) => ({ type: 'page', id, source: 'fr', target, items });

describe('file de traduction traitée dans le navigateur', () => {
	it('s’arrête avec un état clair quand le navigateur ne peut pas faire tourner le moteur', async () => {
		const { engine, created } = fakeEngine(false);
		const server = fakeServer([batch('pg1', 'en', [item('a', 'Bonjour')])]);
		const state = await runBrowserQueue({ siteId: 's1', engine, signal: new AbortController().signal, onState: () => undefined, fetcher: server.fetcher });
		expect(state.phase).toBe('unsupported');
		expect(created).toHaveLength(0);
		expect(server.calls).toHaveLength(0);
	});

	it('traduit lot après lot jusqu’à la file vide, un modèle chargé par langue', async () => {
		const { engine, created } = fakeEngine();
		const server = fakeServer([batch('pg1', 'en', [item('a', 'Bonjour')]), batch('pg2', 'en', [item('b', 'Merci')]), batch('pg1', 'de', [item('a', 'Bonjour')])]);
		const states: RunState[] = [];
		const state = await runBrowserQueue({ siteId: 's1', engine, signal: new AbortController().signal, onState: (next) => states.push(next), fetcher: server.fetcher });
		expect(state).toMatchObject({ phase: 'done', translated: 3, rejected: 0, waiting: 0 });
		expect(created.map((entry) => [entry.options.from, entry.options.to, entry.options.filesUrl, entry.options.recordsUrl])).toEqual([
			['fr', 'en', LINGOJET_MODELS_URL, `${LINGOJET_MODELS_URL}/records.json`],
			['fr', 'de', LINGOJET_MODELS_URL, `${LINGOJET_MODELS_URL}/records.json`]
		]);
		// Le modèle anglais est libéré avant de charger l'allemand, l'allemand à la fin.
		expect(created.map((entry) => entry.calls.disposed)).toEqual([1, 1]);
		expect(states.some((entry) => entry.phase === 'loading' && entry.download?.percent === 25 && entry.download.index === 1 && entry.download.count === 2)).toBe(true);
		expect(server.calls.map((call) => call.route)).toEqual(['browser-batch', 'browser-result', 'browser-batch', 'browser-result', 'browser-batch', 'browser-result', 'browser-batch']);
		// La langue déjà chargée est annoncée au serveur, pour passer d'abord.
		expect(server.calls.filter((call) => call.route === 'browser-batch').map((call) => call.body.prefer)).toEqual([undefined, 'en', 'en', 'de']);
		expect(server.calls[1].body).toEqual({ type: 'page', id: 'pg1', lang: 'en', items: [{ key: 'a', hash: 'h-a', value: 'en:Bonjour' }] });
	});

	it('rappelle au serveur les textes écartés, pour ne pas les recevoir à nouveau', async () => {
		const { engine } = fakeEngine();
		const server = fakeServer([batch('pg1', 'en', [item('a', 'Bonjour'), item('b', 'Merci')]), batch('pg2', 'en', [item('c', 'Salut')])], (body) =>
			body.id === 'pg1' ? { stored: 1, rejected: ['b'], skipped: 0 } : { stored: 1, rejected: [], skipped: 0 }
		);
		const state = await runBrowserQueue({ siteId: 's1', engine, signal: new AbortController().signal, onState: () => undefined, fetcher: server.fetcher });
		expect(state).toMatchObject({ phase: 'done', translated: 2, rejected: 1 });
		expect(server.calls[2].body.tried).toEqual(['page:pg1:en:b']);
	});

	it('s’arrête si la file ne bouge plus', async () => {
		const { engine } = fakeEngine();
		const same = () => batch('pg1', 'en', [item('a', 'Bonjour')]);
		const server = fakeServer([same(), same(), same(), same(), same()], () => ({ stored: 0, rejected: [], skipped: 1 }));
		const state = await runBrowserQueue({ siteId: 's1', engine, signal: new AbortController().signal, onState: () => undefined, fetcher: server.fetcher });
		expect(state.phase).toBe('done');
		expect(server.calls.filter((call) => call.route === 'browser-result')).toHaveLength(3);
	});

	it('libère le moteur et n’envoie plus rien quand l’arrêt est demandé', async () => {
		const { engine, created } = fakeEngine();
		const controller = new AbortController();
		const server = fakeServer([batch('pg1', 'en', [item('a', 'Bonjour')]), batch('pg2', 'en', [item('b', 'Merci')])], (body) => {
			controller.abort();
			return { stored: (body.items as unknown[]).length, rejected: [], skipped: 0 };
		});
		const state = await runBrowserQueue({ siteId: 's1', engine, signal: controller.signal, onState: () => undefined, fetcher: server.fetcher });
		expect(state).toMatchObject({ phase: 'stopped', translated: 1 });
		expect(created[0].calls.disposed).toBe(1);
		expect(server.calls.map((call) => call.route)).toEqual(['browser-batch', 'browser-result']);
	});

	it('rend l’erreur du serveur ou du moteur dans l’état, sans lever', async () => {
		const { engine, created } = fakeEngine();
		const refused = (async () => new Response('non', { status: 409 })) as unknown as typeof fetch;
		expect(await runBrowserQueue({ siteId: 's1', engine, signal: new AbortController().signal, onState: () => undefined, fetcher: refused })).toMatchObject({ phase: 'error', error: 'HTTP 409' });
		engine.createTranslator = async () => {
			throw new Error('lingojet: no model from fr to xx');
		};
		const server = fakeServer([batch('pg1', 'xx', [item('a', 'Bonjour')])]);
		expect(await runBrowserQueue({ siteId: 's1', engine, signal: new AbortController().signal, onState: () => undefined, fetcher: server.fetcher })).toMatchObject({ phase: 'error', error: 'lingojet: no model from fr to xx' });
		expect(created).toHaveLength(0);
	});
});
