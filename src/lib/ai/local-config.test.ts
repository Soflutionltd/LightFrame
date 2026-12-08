import { describe, expect, it } from 'vitest';
import {
	fetchLocalModels,
	isAllowedLocalBaseUrl,
	normalizeLocalBaseUrl,
	parseLocalChatJson,
	runLocalBuilderChat,
	scanLocalAiServers
} from './local-config.js';
import type { Block } from '#lib/types/widget.js';

describe('local-config (oMLX / Ollama / LM Studio / llama-server / Jan)', () => {
	it('normalizes trailing slashes and validates http/https endpoints', () => {
		expect(normalizeLocalBaseUrl('http://localhost:11434/v1///')).toBe('http://localhost:11434/v1');
		expect(isAllowedLocalBaseUrl('http://localhost:11434/v1')).toBe(true);
		expect(isAllowedLocalBaseUrl('http://127.0.0.1:8000/v1')).toBe(true);
		expect(isAllowedLocalBaseUrl('javascript:alert(1)')).toBe(false);
	});

	it('parses local model JSON even when wrapped in markdown fences', () => {
		const wrapped = '```json\n{"reply":"Titre mis à jour","edits":[{"op":"update","block_id":"b1","props":{"title":"Bonjour"}}]}\n```';
		const parsed = parseLocalChatJson(wrapped);
		expect(parsed.reply).toBe('Titre mis à jour');
		expect(parsed.edits).toHaveLength(1);
	});

	it('falls back to plain reply text when a local model answers without JSON', () => {
		const parsed = parseLocalChatJson('Je peux modifier le titre si tu veux.');
		expect(parsed.reply).toBe('Je peux modifier le titre si tu veux.');
		expect(parsed.edits).toEqual([]);
	});

	it('lists models from an OpenAI-compatible local server', async () => {
		const fakeFetch: typeof fetch = async () =>
			new Response(JSON.stringify({ data: [{ id: 'qwen2.5-coder:14b' }, { id: 'llama3.3' }] }), {
				status: 200,
				headers: { 'content-type': 'application/json' }
			});
		const models = await fetchLocalModels('http://127.0.0.1:11434/v1', '', fakeFetch);
		expect(models).toEqual(['qwen2.5-coder:14b', 'llama3.3']);
	});

	it('scans local servers in parallel and distinguishes ready, auth_required, cors_blocked and unreachable', async () => {
		const fakeFetch: typeof fetch = async (input, init) => {
			const url = String(input);
			if (url.startsWith('http://127.0.0.1:8000/')) {
				return new Response(JSON.stringify({ data: [{ id: 'mlx-community/Qwen3-Coder-30B-4bit' }] }), {
					status: 200,
					headers: { 'content-type': 'application/json' }
				});
			}
			if (url.startsWith('http://127.0.0.1:11434/')) {
				if (init?.mode === 'no-cors') {
					return { type: 'opaque', ok: false, status: 0 } as unknown as Response;
				}
				throw new TypeError('Failed to fetch');
			}
			if (url.startsWith('http://127.0.0.1:1234/')) {
				return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
			}
			throw new TypeError('Connection refused');
		};

		const results = await scanLocalAiServers({
			fetcher: fakeFetch,
			timeoutMs: 500,
			origin: 'https://monsite.example'
		});

		expect(results[0].presetId).toBe('omlx');
		expect(results[0].status).toBe('ready');
		expect(results[0].models).toEqual(['mlx-community/Qwen3-Coder-30B-4bit']);

		const lm = results.find((entry) => entry.presetId === 'lmstudio');
		expect(lm?.status).toBe('auth_required');

		const ollama = results.find((entry) => entry.presetId === 'ollama');
		expect(ollama?.status).toBe('cors_blocked');
		expect(ollama?.corsFixCommand).toContain('OLLAMA_ORIGINS "https://monsite.example"');

		const jan = results.find((entry) => entry.presetId === 'jan');
		expect(jan?.status).toBe('unreachable');
	});

	it('calls local /chat/completions and returns parsed edits + usage', async () => {
		const blocks: Block[] = [{ id: 'hero-1', component: 'Hero', props: { title: 'Ancien' }, styles: {} }];
		const fakeFetch: typeof fetch = async () =>
			new Response(
				JSON.stringify({
					choices: [
						{
							message: {
								content: JSON.stringify({
									reply: 'C’est fait.',
									edits: [{ op: 'update', block_id: 'hero-1', props: { title: 'Local' } }]
								})
							}
						}
					],
					usage: { prompt_tokens: 310, completion_tokens: 45 }
				}),
				{ status: 200, headers: { 'content-type': 'application/json' } }
			);

		const out = await runLocalBuilderChat({
			config: { enabled: true, baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5-coder:14b', apiKey: '' },
			message: 'Change le titre en Local',
			history: [],
			blocks,
			selectedBlockId: 'hero-1',
			pageTitle: 'Accueil',
			pageSlug: '/',
			extensions: [],
			fetcher: fakeFetch
		});

		expect(out.reply).toBe('C’est fait.');
		expect(out.edits).toHaveLength(1);
		expect(out.inputTokens).toBe(310);
		expect(out.outputTokens).toBe(45);
	});
});
