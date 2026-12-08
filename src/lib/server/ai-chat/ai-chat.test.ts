import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { D1Like } from '#lib/db/d1-adapter.js';
import type { Block } from '#lib/types/widget.js';
import { runBuilderChat } from './engine.js';
import { getSiteAiSettings, resolveSiteAiRuntime, saveSiteAiSettings } from './settings.js';
import { appendPageChatMessage, clearPageChatMessages, getMonthlyAiUsage, listPageChatMessages } from './store.js';

const INSTANCE_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef';

function createTestDb(): D1Like {
	const raw = new DatabaseSync(':memory:');
	raw.exec(readFileSync('migrations/0056_builder_ai_chat.sql', 'utf8'));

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

		const body = capturedBody as Record<string, unknown> | null;
		expect(body?.tool_choice).toEqual({ type: 'auto' });
		expect(String(body?.system ?? '')).toContain('STRICT BOUNDARY (MANDATORY)');
		expect(String(body?.system ?? '')).toContain('REFUSE IMMEDIATELY');
		expect(result.editsCount).toBe(1);
		expect(result.blocks[0].props.title).toBe('Nouveau titre');
		expect(result.touchedBlockId).toBe('hero-1');
		expect(result.inputTokens).toBe(1200);
		expect(result.outputTokens).toBe(240);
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
