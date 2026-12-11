import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { D1Like } from '#lib/db/d1-adapter.js';
import type { Block } from '#lib/types/widget.js';
import { runBuilderChat } from './engine.js';
import { buildCompactWidgetCatalog, compactBlocksForPrompt, matchTrivialGreeting } from './prompt-optimize.js';
import { getSiteAiSettings, resolveSiteAiRuntime, saveSiteAiSettings } from './settings.js';
import {
	LEGACY_THREAD_ID,
	appendPageChatMessage,
	clearPageChatMessages,
	createPageChatThread,
	deletePageChatThread,
	getMonthlyAiUsage,
	listPageChatMessages,
	listPageChatThreads,
	touchPageChatThread
} from './store.js';

const INSTANCE_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef';

function createTestDb(withCacheColumns = true, withThreads = true): D1Like {
	const raw = new DatabaseSync(':memory:');
	raw.exec(readFileSync('migrations/0056_builder_ai_chat.sql', 'utf8'));
	if (withCacheColumns) {
		raw.exec(readFileSync('migrations/0066_ai_chat_cache_tokens.sql', 'utf8'));
	}
	if (withThreads) {
		raw.exec(readFileSync('migrations/0072_ai_chat_threads.sql', 'utf8'));
	}

	const prepare = (sql: string) => {
		const stmt = raw.prepare(sql);
		let args: unknown[] = [];
		const bound = {
			bind(...values: unknown[]) {
				args = values;
				return bound;
			},
			async first<T>() {
				return (stmt.get(...(args as never[])) as T | undefined) ?? null;
			},
			async all<T>() {
				return { results: stmt.all(...(args as never[])) as T[] };
			},
			async run() {
				const info = stmt.run(...(args as never[]));
				return { success: true, meta: { changes: Number(info.changes ?? 0) } };
			}
		};
		return bound;
	};

	return { prepare } as unknown as D1Like;
}

const SAMPLE_BLOCKS: Block[] = [
	{
		id: 'hero-1',
		component: 'Hero',
		props: { title: 'Bonjour', subtitle: 'Sous-titre' },
		styles: { padding: '80px 24px' }
	}
];

describe('ai-chat settings & store', () => {
	it('encrypts BYOK keys at rest, allows Opus/Fable selection, and resolves runtime cleanly', async () => {
		const db = createTestDb();

		const initial = await getSiteAiSettings(db, 'site-1');
		expect(initial.provider).toBe('workers-ai');
		expect(initial.hasApiKey).toBe(false);

		const saved = await saveSiteAiSettings(
			db,
			'site-1',
			{ provider: 'anthropic', model: 'claude-fable-5-2', apiKey: 'sk-ant-test-key-123', removeApiKey: false },
			INSTANCE_SECRET
		);
		expect(saved.provider).toBe('anthropic');
		expect(saved.model).toBe('claude-fable-5-2');
		expect(saved.hasApiKey).toBe(true);

		// Preserves key when saving a model change with empty apiKey input.
		const updatedModel = await saveSiteAiSettings(
			db,
			'site-1',
			{ provider: 'anthropic', model: 'claude-opus-5-5', apiKey: '', removeApiKey: false },
			INSTANCE_SECRET
		);
		expect(updatedModel.model).toBe('claude-opus-5-5');
		expect(updatedModel.hasApiKey).toBe(true);

		const runtime = await resolveSiteAiRuntime(db, 'site-1', {
			instanceSecret: INSTANCE_SECRET,
			hasWorkersAi: true
		});
		expect(runtime).toEqual({
			provider: 'anthropic',
			model: 'claude-opus-5-5',
			apiKey: 'sk-ant-test-key-123',
			usingSiteKey: true
		});

		// Model override from the builder bar switches directly to Fable 5.2 on the same key.
		const overridden = await resolveSiteAiRuntime(db, 'site-1', {
			instanceSecret: INSTANCE_SECRET,
			hasWorkersAi: true,
			modelOverride: 'claude-fable-5-2'
		});
		expect(overridden?.model).toBe('claude-fable-5-2');
	});

	it('stores page chat history and aggregates monthly token usage and cost', async () => {
		const db = createTestDb();
		await appendPageChatMessage(db, {
			siteId: 'site-1',
			pageId: 'page-1',
			userId: 'user-1',
			role: 'user',
			content: 'Change le titre',
			provider: 'anthropic',
			model: 'claude-opus-5-5',
			inputTokens: 0,
			outputTokens: 0,
			editsCount: 0,
			createdAt: '2026-12-08T08:00:00.000Z'
		});
		await appendPageChatMessage(db, {
			siteId: 'site-1',
			pageId: 'page-1',
			userId: 'user-1',
			role: 'assistant',
			content: 'Titre mis à jour.',
			provider: 'anthropic',
			model: 'claude-opus-5-5',
			inputTokens: 10_000,
			outputTokens: 1_000,
			editsCount: 1,
			createdAt: '2026-12-08T08:00:05.000Z'
		});

		const history = await listPageChatMessages(db, 'site-1', 'page-1');
		expect(history).toHaveLength(2);
		expect(history[0].role).toBe('user');
		expect(history[1].editsCount).toBe(1);

		const usage = await getMonthlyAiUsage(db, 'site-1', new Date('2026-12-10T10:00:00.000Z'));
		expect(usage.calls).toBe(1);
		expect(usage.inputTokens).toBe(10_000);
		expect(usage.outputTokens).toBe(1_000);
		expect(usage.estimatedCostUsd).toBeCloseTo(0.06, 5);

		await clearPageChatMessages(db, 'site-1', 'page-1');
		expect(await listPageChatMessages(db, 'site-1', 'page-1')).toHaveLength(0);
	});

	it('manages multiple conversation threads per page while preserving legacy messages', async () => {
		const db = createTestDb(true, true);

		// Legacy unthreaded message (threadId omitted -> NULL)
		await appendPageChatMessage(db, {
			siteId: 'site-1',
			pageId: 'page-1',
			userId: 'user-1',
			role: 'user',
			content: 'Ancien message sans fil',
			provider: 'anthropic',
			model: 'claude-sonnet-5-5',
			inputTokens: 0,
			outputTokens: 0,
			editsCount: 0,
			createdAt: '2026-12-09T09:00:00.000Z'
		});

		const threadA = await createPageChatThread(db, {
			siteId: 'site-1',
			pageId: 'page-1',
			userId: 'user-1',
			title: 'Refaire la section tarifs',
			createdAt: '2026-12-10T10:00:00.000Z'
		});
		const threadB = await createPageChatThread(db, {
			siteId: 'site-1',
			pageId: 'page-1',
			userId: 'user-1',
			title: 'Corriger le hero mobile',
			createdAt: '2026-12-10T11:00:00.000Z'
		});
		expect(threadA).not.toBeNull();
		expect(threadB).not.toBeNull();

		await appendPageChatMessage(db, {
			siteId: 'site-1',
			pageId: 'page-1',
			threadId: threadA!.id,
			userId: 'user-1',
			role: 'user',
			content: 'Refaire la section tarifs',
			provider: 'anthropic',
			model: 'claude-sonnet-5-5',
			inputTokens: 0,
			outputTokens: 0,
			editsCount: 0,
			createdAt: '2026-12-10T10:00:01.000Z'
		});
		await appendPageChatMessage(db, {
			siteId: 'site-1',
			pageId: 'page-1',
			threadId: threadB!.id,
			userId: 'user-1',
			role: 'user',
			content: 'Corriger le hero mobile',
			provider: 'anthropic',
			model: 'claude-sonnet-5-5',
			inputTokens: 0,
			outputTokens: 0,
			editsCount: 0,
			createdAt: '2026-12-10T11:00:01.000Z'
		});
		await touchPageChatThread(db, 'site-1', 'page-1', threadB!.id, '2026-12-10T11:00:02.000Z');

		const threads = await listPageChatThreads(db, 'site-1', 'page-1');
		expect(threads.map((t) => t.id)).toEqual([threadB!.id, threadA!.id, LEGACY_THREAD_ID]);
		expect(threads[0].messageCount).toBe(1);
		expect(threads[2].title).toBe('Ancien message sans fil');

		expect(await listPageChatMessages(db, 'site-1', 'page-1', 20, threadA!.id)).toHaveLength(1);
		expect(await listPageChatMessages(db, 'site-1', 'page-1', 20, LEGACY_THREAD_ID)).toHaveLength(1);

		await deletePageChatThread(db, 'site-1', 'page-1', threadA!.id);
		const afterDelete = await listPageChatThreads(db, 'site-1', 'page-1');
		expect(afterDelete.map((t) => t.id)).toEqual([threadB!.id, LEGACY_THREAD_ID]);
		expect(await listPageChatMessages(db, 'site-1', 'page-1', 20, threadA!.id)).toHaveLength(0);
	});

	it('falls back cleanly when migration 0072 has not run yet', async () => {
		const legacyDb = createTestDb(true, false);
		expect(
			await createPageChatThread(legacyDb, {
				siteId: 'site-1',
				pageId: 'page-1',
				userId: 'user-1',
				title: 'Test'
			})
		).toBeNull();
		await appendPageChatMessage(legacyDb, {
			siteId: 'site-1',
			pageId: 'page-1',
			threadId: LEGACY_THREAD_ID,
			userId: 'user-1',
			role: 'user',
			content: 'Message sur base non migrée',
			provider: 'anthropic',
			model: 'claude-sonnet-5-5',
			inputTokens: 0,
			outputTokens: 0,
			editsCount: 0,
			createdAt: '2026-12-10T12:00:00.000Z'
		});
		const threads = await listPageChatThreads(legacyDb, 'site-1', 'page-1');
		expect(threads).toHaveLength(1);
		expect(threads[0].id).toBe(LEGACY_THREAD_ID);
		expect(await listPageChatMessages(legacyDb, 'site-1', 'page-1', 20, LEGACY_THREAD_ID)).toHaveLength(1);
	});
});

describe('ai-chat engine', () => {
	it('applies Anthropic tool_use edits via planPageEdits with non-forced tool_choice', async () => {
		let capturedBody: Record<string, unknown> | null = null;
		const fakeFetch: typeof fetch = async (_url, init) => {
			capturedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
			return new Response(
				JSON.stringify({
					content: [
						{ type: 'text', text: 'J’ai mis à jour le titre principal.' },
						{
							type: 'tool_use',
							name: 'apply_page_edits',
							input: {
								summary: 'Titre modifié',
								edits: [{ op: 'update', block_id: 'hero-1', props: { title: 'Nouveau titre' } }]
							}
						}
					],
					usage: { input_tokens: 1200, output_tokens: 240 }
				}),
				{ status: 200, headers: { 'content-type': 'application/json' } }
			);
		};

		const result = await runBuilderChat({
			provider: 'anthropic',
			model: 'claude-fable-5-2',
			apiKey: 'sk-ant-demo',
			fetcher: fakeFetch,
			message: 'Change le titre en Nouveau titre',
			history: [],
			blocks: SAMPLE_BLOCKS,
			extensions: []
		});

		const body = capturedBody as {
			tool_choice?: unknown;
			system?: Array<{ type: string; text: string; cache_control?: { type: string } }>;
		} | null;
		expect(body?.tool_choice).toEqual({ type: 'auto' });
		expect(Array.isArray(body?.system)).toBe(true);
		expect(body?.system?.[0]?.cache_control).toEqual({ type: 'ephemeral' });
		expect(body?.system?.[1]?.cache_control).toEqual({ type: 'ephemeral' });
		const systemText = (body?.system ?? []).map((b) => b.text).join('\n');
		expect(systemText).toContain('STRICT BOUNDARY (MANDATORY)');
		expect(systemText).toContain('REFUSE IMMEDIATELY');
		expect(result.editsCount).toBe(1);
		expect(result.blocks[0].props.title).toBe('Nouveau titre');
		expect(result.touchedBlockId).toBe('hero-1');
		expect(result.inputTokens).toBe(1200);
		expect(result.outputTokens).toBe(240);
		expect(result.cacheReadTokens).toBe(0);
		expect(result.cacheWriteTokens).toBe(0);
	});

	it('short-circuits trivial greetings at 0 tokens without calling any LLM provider', async () => {
		let fetchCalls = 0;
		const fakeFetch: typeof fetch = async () => {
			fetchCalls += 1;
			throw new Error('Should not be called for trivial greetings');
		};

		const result = await runBuilderChat({
			provider: 'anthropic',
			model: 'claude-sonnet-5-5',
			apiKey: 'sk-ant-demo',
			fetcher: fakeFetch,
			message: 'Test.',
			history: [],
			blocks: SAMPLE_BLOCKS,
			siteLanguage: 'fr',
			extensions: []
		});

		expect(fetchCalls).toBe(0);
		expect(result.editsCount).toBe(0);
		expect(result.inputTokens).toBe(0);
		expect(result.outputTokens).toBe(0);
		expect(result.cacheReadTokens).toBe(0);
		expect(result.reply).toContain("assistant IA de LightFrame");
		expect(matchTrivialGreeting('Change le logo en jaune', 'fr')).toBeNull();
		expect(matchTrivialGreeting('hello!', 'fr')).toContain('LightFrame AI assistant');
	});

	it('tracks Anthropic cache read/write tokens and computes discounted monthly cost', async () => {
		const db = createTestDb(true);
		const fakeFetch: typeof fetch = async () =>
			new Response(
				JSON.stringify({
					content: [{ type: 'text', text: 'Fait.' }],
					usage: {
						input_tokens: 150,
						output_tokens: 40,
						cache_read_input_tokens: 10_000,
						cache_creation_input_tokens: 0
					}
				}),
				{ status: 200, headers: { 'content-type': 'application/json' } }
			);

		const result = await runBuilderChat({
			provider: 'anthropic',
			model: 'claude-sonnet-5-5',
			apiKey: 'sk-ant-demo',
			fetcher: fakeFetch,
			message: 'Quel est le titre ?',
			history: [],
			blocks: SAMPLE_BLOCKS,
			extensions: []
		});

		expect(result.inputTokens).toBe(150);
		expect(result.cacheReadTokens).toBe(10_000);
		expect(result.outputTokens).toBe(40);

		await appendPageChatMessage(db, {
			siteId: 'site-1',
			pageId: 'page-1',
			userId: 'user-1',
			role: 'assistant',
			content: result.reply,
			provider: 'anthropic',
			model: 'claude-sonnet-5-5',
			inputTokens: result.inputTokens,
			outputTokens: result.outputTokens,
			cacheReadTokens: result.cacheReadTokens,
			cacheWriteTokens: result.cacheWriteTokens,
			editsCount: 0,
			createdAt: '2026-12-10T09:00:00.000Z'
		});

		const usage = await getMonthlyAiUsage(db, 'site-1', new Date('2026-12-10T10:00:00.000Z'));
		expect(usage.cacheReadTokens).toBe(10_000);
		// 150 * $2/M ($0.0003) + 10k * $0.10/M ($0.001) + 40 * $10/M ($0.0004) = $0.0017 (vs $0.0207 uncached)
		expect(usage.estimatedCostUsd).toBeCloseTo(0.0017, 6);

		// Also gracefully works on a legacy DB without migration 0066
		const legacyDb = createTestDb(false);
		await appendPageChatMessage(legacyDb, {
			siteId: 'site-1',
			pageId: 'page-1',
			userId: 'user-1',
			role: 'assistant',
			content: 'Legacy ok',
			provider: 'anthropic',
			model: 'claude-haiku-5-5',
			inputTokens: 1_000,
			outputTokens: 100,
			cacheReadTokens: 5_000,
			editsCount: 0,
			createdAt: '2026-12-10T09:00:00.000Z'
		});
		const legacyUsage = await getMonthlyAiUsage(legacyDb, 'site-1', new Date('2026-12-10T10:00:00.000Z'));
		expect(legacyUsage.calls).toBe(1);
		expect(legacyUsage.inputTokens).toBe(1_000);
		const legacyList = await listPageChatMessages(legacyDb, 'site-1', 'page-1');
		expect(legacyList).toHaveLength(1);
		expect(legacyList[0].content).toBe('Legacy ok');
	});

	it('compacts block trees by stripping default props/styles and base64 image blobs while keeping edits intact', () => {
		const bigDataUrl = `data:image/png;base64,${'A'.repeat(400)}`;
		const blocks: Block[] = [
			{
				id: 'b-1',
				component: 'Text',
				props: { content: 'Texte modifié', unusedEmpty: '' },
				styles: { padding: '', color: '#dab639' },
				children: []
			},
			{
				id: 'b-2',
				component: 'Image',
				props: { src: bigDataUrl, alt: 'Logo violet' },
				styles: {}
			}
		];

		const compacted = compactBlocksForPrompt(blocks);
		const serialized = JSON.stringify(compacted);
		expect(serialized).toContain('#dab639');
		expect(serialized).toContain('Logo violet');
		expect(serialized).toContain('[data-image-omitted:');
		expect(serialized).not.toContain('AAAA');
		expect(serialized).not.toContain('unusedEmpty');
		expect(serialized).not.toContain('"children":[]');

		const catalog = buildCompactWidgetCatalog([]);
		expect(catalog).toContain('Hero(');
		expect(catalog).toContain('Section*(');
	});

	it('focuses distant branches on large pages when a block is selected, unless the request is page-wide', () => {
		const largeTree: Block[] = Array.from({ length: 24 }, (_, idx) => ({
			id: `sec-${idx}`,
			component: 'Section',
			props: {},
			styles: { backgroundColor: `#1122${String(idx).padStart(2, '0')}` },
			children: [
				{
					id: `txt-${idx}`,
					component: 'Text',
					props: { content: `Paragraphe détaillé numéro ${idx} avec beaucoup de contenu éditorial spécifique.` },
					styles: { color: '#ff00aa' }
				}
			]
		}));

		const focused = compactBlocksForPrompt(largeTree, {
			selectedBlockId: 'txt-10',
			userMessage: 'Change la couleur de ce texte en bleu'
		});
		const focusedJson = JSON.stringify(focused);
		// Selected branch preserves full styles and text
		expect(focusedJson).toContain('#ff00aa');
		expect(focusedJson).toContain('Paragraphe détaillé numéro 10');
		// Distant branch is summarized with `component` + `preview` and drops verbose styles
		expect((focused[0] as { component: string }).component).toBe('Section');
		expect(focusedJson).not.toContain('#112200');

		// Global request keeps full compacted details for every block
		const globalView = compactBlocksForPrompt(largeTree, {
			selectedBlockId: 'txt-10',
			userMessage: 'Change la palette de toute la page'
		});
		expect(JSON.stringify(globalView)).toContain('#112200');
	});

	it('rejects unsafe javascript: URLs proposed by an AI model without mutating blocks', async () => {
		const fakeFetch: typeof fetch = async () =>
			new Response(
				JSON.stringify({
					choices: [
						{
							message: {
								content: null,
								tool_calls: [
									{
										function: {
											name: 'apply_page_edits',
											arguments: JSON.stringify({
												edits: [
													{
														op: 'update',
														block_id: 'hero-1',
														props: { buttonLink: 'javascript:alert(1)' }
													}
												]
											})
										}
									}
								]
							}
						}
					],
					usage: { prompt_tokens: 500, completion_tokens: 80 }
				}),
				{ status: 200, headers: { 'content-type': 'application/json' } }
			);

		await expect(
			runBuilderChat({
				provider: 'openai',
				model: 'gpt-5.4-mini',
				apiKey: 'sk-openai-demo',
				fetcher: fakeFetch,
				message: 'Ajoute un lien',
				history: [],
				blocks: SAMPLE_BLOCKS,
				extensions: []
			})
		).rejects.toThrow(/javascript:/i);
	});

	it('refuses widgets belonging to inactive extensions', async () => {
		const fakeWorkersAi = {
			async run() {
				return {
					response: JSON.stringify({
						reply: 'Ajouté',
						edits: [{ op: 'insert', parent_id: null, block: { component: 'ArtworkGrid', props: {}, styles: {} } }]
					})
				};
			}
		};

		await expect(
			runBuilderChat({
				provider: 'workers-ai',
				model: '@cf/meta/llama-3.1-8b-instruct',
				apiKey: null,
				workersAi: fakeWorkersAi,
				message: 'Ajoute une grille d’œuvres',
				history: [],
				blocks: SAMPLE_BLOCKS,
				extensions: []
			})
		).rejects.toThrow(/ArtworkGrid/);
	});
});
