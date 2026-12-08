import { describe, expect, it } from 'vitest';
import { runExtensionAiChat } from './extension-engine.js';
import {
	fetchSatelliteAiTools,
	isSameHostToolEndpoint,
	sanitizeToolDefinitions,
	type ExtensionAiToolDefinition
} from '#lib/extensions/ai-tools.js';
import { validateExtensionPackageManifest } from '#lib/extensions/contract.js';
import { extensionForAdminPath } from '#lib/extensions/index.js';
import { screensFromSatelliteManifest } from '#lib/server/satellite-extensions.js';

const SAMPLE_TOOLS: ExtensionAiToolDefinition[] = [
	{
		name: 'list_items',
		description: 'List items',
		inputSchema: { type: 'object', properties: {} },
		mutating: false
	},
	{
		name: 'update_item',
		description: 'Update an item',
		inputSchema: { type: 'object', properties: { id: { type: 'string' }, price: { type: 'number' } }, required: ['id'] },
		mutating: true
	}
];

describe('extension AI tool contract & safety', () => {
	it('accepts same-origin aiToolsEndpoint and rejects cross-origin or traversal paths', () => {
		expect(isSameHostToolEndpoint('/admin/catalogue/api/ai-tools')).toBe(true);
		expect(isSameHostToolEndpoint('https://evil.example/tools')).toBe(false);
		expect(isSameHostToolEndpoint('//evil.example/tools')).toBe(false);
		expect(isSameHostToolEndpoint('/admin/../secret')).toBe(false);
	});

	it('propagates aiToolsEndpoint from satellite manifests to linked screens', () => {
		const manifest = validateExtensionPackageManifest({
			apiVersion: 1,
			id: 'catalogue',
			name: 'Catalogue',
			version: '1.0.0',
			description: 'Catalogue produits',
			author: 'MonApp',
			mode: 'satellite',
			permissions: ['site:read'],
			aiToolsEndpoint: '/admin/catalogue/api/ai-tools',
			screens: [
				{ label: 'Catalogue', path: '/admin/catalogue' },
				{ label: 'Publications', path: '/admin/publications', aiToolsEndpoint: '/admin/publications/api/ai-tools' }
			]
		});
		const screens = screensFromSatelliteManifest(manifest, '/admin/catalogue');
		expect(screens).toEqual([
			{ label: 'Catalogue', path: '/admin/catalogue', aiToolsEndpoint: '/admin/catalogue/api/ai-tools' },
			{ label: 'Publications', path: '/admin/publications', aiToolsEndpoint: '/admin/publications/api/ai-tools' }
		]);
	});

	it('resolves built-in extension context from admin relative path', () => {
		expect(extensionForAdminPath(['shop', 'gallery'], '/shop/products')).toBe('shop');
		expect(extensionForAdminPath(['shop', 'gallery'], '/artworks/123')).toBe('gallery');
		expect(extensionForAdminPath(['shop'], '/artworks')).toBeNull();
		expect(extensionForAdminPath(['shop'], '/pages')).toBeNull();
	});

	it('sanitizes and fetches satellite tool definitions safely', async () => {
		const fakeFetch: typeof fetch = async (input, init) => {
			expect(String(input)).toBe('https://site.example/admin/catalogue/api/ai-tools');
			expect((init?.headers as Record<string, string>)?.cookie).toBe('sid=123');
			return new Response(
				JSON.stringify({
					contextSummary: '1724 products',
					tools: [
						{ name: 'search_products', description: 'Search catalog', inputSchema: { type: 'object' }, mutating: false },
						{ name: 'bad name!', description: 'Should be skipped' }
					]
				}),
				{ status: 200, headers: { 'content-type': 'application/json' } }
			);
		};
		const discovered = await fetchSatelliteAiTools('https://site.example', '/admin/catalogue/api/ai-tools', 'sid=123', fakeFetch);
		expect(discovered.contextSummary).toBe('1724 products');
		expect(discovered.tools).toHaveLength(1);
		expect(discovered.tools[0].name).toBe('search_products');
		expect(sanitizeToolDefinitions('not-an-array')).toEqual([]);
	});
});

describe('runExtensionAiChat', () => {
	it('runs a read-then-write tool loop and executes a single mutation immediately', async () => {
		let turn = 0;
		const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
		const fakeFetch: typeof fetch = async () => {
			turn += 1;
			if (turn === 1) {
				return new Response(
					JSON.stringify({
						choices: [
							{
								message: {
									content: null,
									tool_calls: [{ id: 'c1', function: { name: 'list_items', arguments: '{}' } }]
								}
							}
						]
					}),
					{ status: 200 }
				);
			}
			if (turn === 2) {
				return new Response(
					JSON.stringify({
						choices: [
							{
								message: {
									content: null,
									tool_calls: [
										{ id: 'c2', function: { name: 'update_item', arguments: '{"id":"p1","price":99}' } }
									]
								}
							}
						]
					}),
					{ status: 200 }
				);
			}
			return new Response(
				JSON.stringify({
					choices: [{ message: { content: 'Produit p1 passé à 99 €.' } }]
				}),
				{ status: 200 }
			);
		};

		const result = await runExtensionAiChat({
			provider: 'openrouter',
			model: 'anthropic/claude-sonnet-4.5',
			apiKey: 'sk-or-v1-test',
			fetcher: fakeFetch,
			contextLabel: 'Catalogue',
			message: 'Passe p1 à 99 €',
			history: [],
			tools: SAMPLE_TOOLS,
			executeTool: async (name, args) => {
				calls.push({ name, args });
				if (name === 'list_items') return { ok: true, data: [{ id: 'p1', price: 120 }] };
				return { ok: true, data: { updated: true }, refreshHint: 'reload' };
			}
		});

		expect(calls).toEqual([
			{ name: 'list_items', args: {} },
			{ name: 'update_item', args: { id: 'p1', price: 99 } }
		]);
		expect(result.mutated).toBe(true);
		expect(result.refreshHint).toBe('reload');
		expect(result.pendingActions).toEqual([]);
		expect(result.reply).toBe('Produit p1 passé à 99 €.');
	});

	it('queues bulk mutations (> 1 mutating call in one turn) for user confirmation instead of writing immediately', async () => {
		const executedCalls: string[] = [];
		const fakeFetch: typeof fetch = async () =>
			new Response(
				JSON.stringify({
					content: [
						{ type: 'text', text: 'Je propose de modifier ces 2 articles.' },
						{ type: 'tool_use', id: 'u1', name: 'update_item', input: { id: 'p1', price: 50 } },
						{ type: 'tool_use', id: 'u2', name: 'update_item', input: { id: 'p2', price: 60 } }
					]
				}),
				{ status: 200 }
			);

		const result = await runExtensionAiChat({
			provider: 'anthropic',
			model: 'claude-sonnet-4-5',
			apiKey: 'sk-ant-test',
			fetcher: fakeFetch,
			contextLabel: 'Catalogue',
			message: 'Passe p1 à 50 € et p2 à 60 €',
			history: [],
			tools: SAMPLE_TOOLS,
			executeTool: async (name) => {
				executedCalls.push(name);
				return { ok: true };
			}
		});

		expect(executedCalls).toEqual([]);
		expect(result.mutated).toBe(false);
		expect(result.pendingActions).toHaveLength(2);
		expect(result.pendingActions[0].tool).toBe('update_item');
		expect(result.pendingActions[1].arguments).toEqual({ id: 'p2', price: 60 });
	});
});
