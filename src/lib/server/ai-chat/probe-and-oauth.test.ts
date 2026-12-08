import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { D1Like } from '#lib/db/d1-adapter.js';
import type { Block } from '#lib/types/widget.js';
import { runBuilderChat } from './engine.js';
import { buildOpenRouterAuthUrl, createPkcePair, exchangeOpenRouterCode, openPkceCookie, sanitizeReturnTo, sealPkceCookie } from './openrouter-oauth.js';
import { probeAiProvider } from './probe.js';
import { getDecryptedProviderKey, getSiteAiSettings, resolveSiteAiRuntime, saveSiteAiSettings } from './settings.js';

const INSTANCE_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef';

function createMigratedDb(): D1Like {
	const raw = new DatabaseSync(':memory:');
	raw.exec(readFileSync('migrations/0056_builder_ai_chat.sql', 'utf8'));
	raw.exec(readFileSync('migrations/0060_ai_provider_keys.sql', 'utf8'));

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

const BLOCKS: Block[] = [{ id: 'hero-1', component: 'Hero', props: { title: 'Avant' }, styles: {} }];

describe('multi-provider AI settings (migration 0060)', () => {
	it('keeps encrypted API keys independently per provider without overwriting other providers', async () => {
		const db = createMigratedDb();

		await saveSiteAiSettings(
			db,
			'site-1',
			{ provider: 'anthropic', model: 'claude-sonnet-5-5', apiKey: 'sk-ant-api03-111122223333aaaa', removeApiKey: false },
			INSTANCE_SECRET
		);
		await saveSiteAiSettings(
			db,
			'site-1',
			{ provider: 'openrouter', model: 'anthropic/claude-sonnet-4.5', apiKey: 'sk-or-v1-999988887777bbbb', removeApiKey: false },
			INSTANCE_SECRET
		);

		const settings = await getSiteAiSettings(db, 'site-1');
		expect(settings.provider).toBe('openrouter');
		expect(settings.keys.anthropic.hasKey).toBe(true);
		expect(settings.keys.anthropic.keyHint).toBe('sk-ant…aaaa');
		expect(settings.keys.openrouter.hasKey).toBe(true);
		expect(settings.keys.openrouter.keyHint).toBe('sk-or-…bbbb');
		expect(settings.keys.gemini.hasKey).toBe(false);

		// Switching back to Anthropic without retyping the key reuses the saved Anthropic key.
		await saveSiteAiSettings(
			db,
			'site-1',
			{ provider: 'anthropic', model: 'claude-opus-5-5', apiKey: '', removeApiKey: false },
			INSTANCE_SECRET
		);
		const runtime = await resolveSiteAiRuntime(db, 'site-1', { instanceSecret: INSTANCE_SECRET, hasWorkersAi: true });
		expect(runtime?.provider).toBe('anthropic');
		expect(runtime?.apiKey).toBe('sk-ant-api03-111122223333aaaa');

		// OpenRouter key is still stored intact.
		const openRouterKey = await getDecryptedProviderKey(db, 'site-1', 'openrouter', INSTANCE_SECRET);
		expect(openRouterKey).toBe('sk-or-v1-999988887777bbbb');
	});
});

describe('probeAiProvider (zero-cost key validation + live model catalog)', () => {
	it('probes Anthropic /v1/models and merges live models with presets', async () => {
		const fakeFetch: typeof fetch = async (input) => {
			expect(String(input)).toContain('api.anthropic.com/v1/models');
			return new Response(
				JSON.stringify({
					data: [
						{ id: 'claude-sonnet-5-5', display_name: 'Claude Sonnet 5.5' },
						{ id: 'claude-preview-x', display_name: 'Claude Preview X' }
					]
				}),
				{ status: 200, headers: { 'content-type': 'application/json' } }
			);
		};
		const result = await probeAiProvider({ provider: 'anthropic', apiKey: 'sk-ant-valid', fetcher: fakeFetch });
		expect(result.ok).toBe(true);
		expect(result.models[0].id).toBe('claude-sonnet-5-5');
		expect(result.models[0].recommended).toBe(true);
		expect(result.models.some((m) => m.id === 'claude-preview-x')).toBe(true);
	});

	it('probes OpenRouter key + models and returns remaining credits', async () => {
		const fakeFetch: typeof fetch = async (input) => {
			const url = String(input);
			if (url.endsWith('/key')) {
				return new Response(JSON.stringify({ data: { limit_remaining: 12.5 } }), { status: 200 });
			}
			return new Response(
				JSON.stringify({ data: [{ id: 'anthropic/claude-sonnet-4.5', name: 'Anthropic: Claude Sonnet 4.5' }] }),
				{ status: 200 }
			);
		};
		const result = await probeAiProvider({ provider: 'openrouter', apiKey: 'sk-or-v1-abc', fetcher: fakeFetch });
		expect(result.ok).toBe(true);
		expect(result.creditsRemainingUsd).toBe(12.5);
		expect(result.models[0].id).toBe('anthropic/claude-sonnet-4.5');
	});

	it('probes Gemini models filtered by generateContent capability', async () => {
		const fakeFetch: typeof fetch = async () =>
			new Response(
				JSON.stringify({
					models: [
						{ name: 'models/gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', supportedGenerationMethods: ['generateContent'] },
						{ name: 'models/text-embedding-004', displayName: 'Embedding', supportedGenerationMethods: ['embedContent'] }
					]
				}),
				{ status: 200 }
			);
		const result = await probeAiProvider({ provider: 'gemini', apiKey: 'AIzaValidKey', fetcher: fakeFetch });
		expect(result.ok).toBe(true);
		expect(result.models.map((m) => m.id)).toContain('gemini-2.5-flash');
		expect(result.models.map((m) => m.id)).not.toContain('text-embedding-004');
	});

	it('returns clear error on 401 rejected key', async () => {
		const fakeFetch: typeof fetch = async () =>
			new Response(JSON.stringify({ error: { message: 'Invalid API key' } }), { status: 401 });
		const result = await probeAiProvider({ provider: 'openai', apiKey: 'sk-bad', fetcher: fakeFetch });
		expect(result.ok).toBe(false);
		expect(result.error).toContain('Invalid API key');
	});
});

describe('OpenRouter OAuth PKCE helpers', () => {
	it('creates S256 PKCE pairs, seals/opens cookies and exchanges auth code', async () => {
		const pair = await createPkcePair();
		expect(pair.codeVerifier.length).toBeGreaterThanOrEqual(40);
		expect(pair.codeChallenge).not.toBe(pair.codeVerifier);

		const authUrl = buildOpenRouterAuthUrl({
			callbackUrl: 'https://site.example/api/sites/s1/ai-settings/openrouter/callback?state=xyz',
			codeChallenge: pair.codeChallenge
		});
		expect(authUrl).toContain('https://openrouter.ai/auth?');
		expect(authUrl).toContain('code_challenge_method=S256');

		const sealed = await sealPkceCookie(
			{ state: pair.state, codeVerifier: pair.codeVerifier, siteId: 's1', returnTo: '/admin/connect', popup: true, createdAt: 1000 },
			INSTANCE_SECRET
		);
		const opened = await openPkceCookie(sealed, INSTANCE_SECRET, 2000);
		expect(opened?.state).toBe(pair.state);
		expect(opened?.popup).toBe(true);
		// Expired after 10 min
		expect(await openPkceCookie(sealed, INSTANCE_SECRET, 1000 + 11 * 60 * 1000)).toBeNull();

		const exchanged = await exchangeOpenRouterCode({
			code: 'auth-code-123',
			codeVerifier: pair.codeVerifier,
			fetcher: async () => new Response(JSON.stringify({ key: 'sk-or-v1-livekey', user_id: 'u1' }), { status: 200 })
		});
		expect(exchanged.key).toBe('sk-or-v1-livekey');

		expect(sanitizeReturnTo('/admin/connect', '/')).toBe('/admin/connect');
		expect(sanitizeReturnTo('https://evil.example', '/admin/connect')).toBe('/admin/connect');
		expect(sanitizeReturnTo('//evil.example', '/admin/connect')).toBe('/admin/connect');
	});
});

describe('OpenRouter & Gemini chat execution', () => {
	it('executes Gemini functionCall edits cleanly', async () => {
		const result = await runBuilderChat({
			provider: 'gemini',
			model: 'gemini-2.5-flash',
			apiKey: 'AIza-test',
			message: 'Change le titre en Après',
			history: [],
			blocks: BLOCKS,
			extensions: [],
			fetcher: async (input) => {
				expect(String(input)).toContain('gemini-2.5-flash:generateContent');
				return new Response(
					JSON.stringify({
						candidates: [
							{
								content: {
									parts: [
										{
											functionCall: {
												name: 'apply_page_edits',
												args: {
													summary: 'Titre mis à jour.',
													edits: [{ op: 'update', block_id: 'hero-1', props: { title: 'Après' } }]
												}
											}
										}
									]
								}
							}
						],
						usageMetadata: { promptTokenCount: 200, candidatesTokenCount: 40 }
					}),
					{ status: 200 }
				);
			}
		});
		expect(result.editsCount).toBe(1);
		expect((result.blocks[0].props as { title: string }).title).toBe('Après');
		expect(result.inputTokens).toBe(200);
	});

	it('executes OpenRouter tool_calls edits cleanly', async () => {
		const result = await runBuilderChat({
			provider: 'openrouter',
			model: 'anthropic/claude-sonnet-4.5',
			apiKey: 'sk-or-v1-test',
			message: 'Change le titre',
			history: [],
			blocks: BLOCKS,
			extensions: [],
			fetcher: async (input) => {
				expect(String(input)).toBe('https://openrouter.ai/api/v1/chat/completions');
				return new Response(
					JSON.stringify({
						choices: [
							{
								message: {
									content: 'Fait.',
									tool_calls: [
										{
											function: {
												name: 'apply_page_edits',
												arguments: JSON.stringify({
													edits: [{ op: 'update', block_id: 'hero-1', props: { title: 'Via OpenRouter' } }]
												})
											}
										}
									]
								}
							}
						],
						usage: { prompt_tokens: 180, completion_tokens: 30 }
					}),
					{ status: 200 }
				);
			}
		});
		expect(result.editsCount).toBe(1);
		expect((result.blocks[0].props as { title: string }).title).toBe('Via OpenRouter');
	});
});
