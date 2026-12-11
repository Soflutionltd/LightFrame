import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Site } from '#lib/types/index.js';
import type { McpCaller } from './shared.js';

const mockSite: Site = {
	id: 'site-1',
	user_id: 'owner-1',
	name: 'Mon Site',
	slug: 'mon-site',
	favicon_url: undefined,
	global_styles: {},
	seo_defaults: {},
	settings: {},
	extensions: [],
	sidebar_hidden_extensions: [],
	linked_screens: [
		{
			label: 'Questionnaire',
			path: '/admin/quiz',
			extensionId: 'quiz-engine',
			version: '1.0.0',
			aiToolsEndpoint: '/admin/quiz/api/ai-tools',
			publicPreviewPath: '/questionnaire',
			sections: [
				{ kind: 'content', label: 'Contenus', path: '/admin/quiz/contenus' },
				{ kind: 'catalog', label: 'Catalogue', path: '/admin/quiz/catalogue' },
				{ kind: 'visual', label: 'Visuel', path: '/admin/quiz/visuel', aiToolsEndpoint: '/admin/quiz/api/visual-tools' },
				{ kind: 'engine', label: 'Moteur', path: '/admin/quiz/moteur' }
			]
		}
	],
	is_published: true,
	created_at: '2026-01-01T00:00:00.000Z',
	updated_at: '2026-01-01T00:00:00.000Z'
};

let pendingApprovalResponse: { content: Array<{ type: 'text'; text: string }> } | null = null;

vi.mock('#lib/server/site-access.js', () => ({
	requireSiteAccess: async () => ({ site: mockSite, role: 'owner' })
}));

vi.mock('#lib/server/platform.js', () => ({
	getEnvString: (key: string) => (key === 'BETTER_AUTH_SECRET' ? 'mcp-ext-test-secret-0123456789' : '')
}));

vi.mock('#lib/db/server.js', () => ({
	getServerD1: () => null,
	getServerDb: () => ({})
}));

vi.mock('./shared.js', async (importOriginal) => {
	const actual = await importOriginal<typeof import('./shared.js')>();
	return {
		...actual,
		awaitingApproval: async () => pendingApprovalResponse,
		liveWriteDone: async (_caller: unknown, _info: unknown, payload: Record<string, unknown>) => actual.success(payload)
	};
});

const { extensionTools } = await import('./tools-extensions.js');
const { LINKED_ASSERTION_HEADER, verifyLinkedAssertion } = await import('#lib/server/linked-assertion.js');

const caller: McpCaller = {
	userId: 'owner-1',
	clientId: 'claude-client',
	origin: 'https://demo.example',
	email: 'owner@example.com',
	context: { ip: null, country: null, userAgent: null, path: '/mcp' },
	toolNames: ['extensions_list', 'extension_tool_call']
};

const listTool = extensionTools.find((t) => t.name === 'extensions_list')!;
const callTool = extensionTools.find((t) => t.name === 'extension_tool_call')!;

function parseJson(res: { content: Array<{ type: string; text?: string }> }): Record<string, unknown> {
	const first = res.content[0];
	return JSON.parse(first?.text ?? '{}') as Record<string, unknown>;
}

describe('MCP extension tools (extensions_list & extension_tool_call)', () => {
	const originalFetch = globalThis.fetch;

	beforeEach(() => {
		pendingApprovalResponse = null;
	});

	afterEach(() => {
		globalThis.fetch = originalFetch;
	});

	it('discovers satellite tools across main and section endpoints with signed X-LightFrame-Assertion', async () => {
		const seenAssertions: string[] = [];
		globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = String(input);
			const headers = new Headers(init?.headers);
			const assertion = headers.get(LINKED_ASSERTION_HEADER);
			if (assertion) seenAssertions.push(assertion);

			if (url.endsWith('/admin/quiz/api/ai-tools')) {
				return Response.json({
					contextSummary: 'Quiz content and engine rules',
					tools: [
						{
							name: 'rules_get',
							description: 'Read engine rules',
							inputSchema: { type: 'object', properties: {} },
							mutating: false
						}
					]
				});
			}
			if (url.endsWith('/admin/quiz/api/visual-tools')) {
				return Response.json({
					tools: [
						{
							name: 'visual_update',
							description: 'Update animations and theme CSS',
							inputSchema: { type: 'object', properties: { css: { type: 'string' } } },
							mutating: true
						}
					]
				});
			}
			return new Response('not found', { status: 404 });
		}) as typeof fetch;

		const res = await listTool.run(caller, { site_id: 'site-1' });
		const body = parseJson(res as { content: Array<{ type: string; text?: string }> });
		const extensions = body.extensions as Array<Record<string, unknown>>;
		expect(extensions).toHaveLength(1);
		expect(extensions[0]?.extension_id).toBe('quiz-engine');
		expect(extensions[0]?.public_preview_url).toBe('https://demo.example/questionnaire');
		expect((extensions[0]?.sections as unknown[]).length).toBe(4);
		expect((extensions[0]?.tools as Array<{ name: string }>).map((t) => t.name)).toEqual(['rules_get', 'visual_update']);

		expect(seenAssertions.length).toBeGreaterThanOrEqual(2);
		const verified = await verifyLinkedAssertion(seenAssertions[0]!, 'mcp-ext-test-secret-0123456789');
		expect(verified?.sub).toBe('owner-1');
		expect(verified?.siteId).toBe('site-1');
		expect(verified?.clientId).toBe('claude-client');
	});

	it('executes read-only satellite tools directly and requires approval for mutating ones', async () => {
		const postCalls: Array<{ url: string; body: unknown }> = [];
		globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = String(input);
			const method = init?.method ?? 'GET';
			if (method === 'GET' && url.endsWith('/admin/quiz/api/ai-tools')) {
				return Response.json({
					tools: [{ name: 'rules_get', description: 'Read rules', inputSchema: { type: 'object' }, mutating: false }]
				});
			}
			if (method === 'GET' && url.endsWith('/admin/quiz/api/visual-tools')) {
				return Response.json({
					tools: [{ name: 'visual_update', description: 'Update CSS', inputSchema: { type: 'object' }, mutating: true }]
				});
			}
			if (method === 'POST') {
				postCalls.push({ url, body: JSON.parse(String(init?.body ?? '{}')) });
				return Response.json({ ok: true, data: { updated: true }, refreshHint: 'reload' });
			}
			return new Response('not found', { status: 404 });
		}) as typeof fetch;

		// 1. Read-only executes immediately
		const readRes = await callTool.run(caller, {
			site_id: 'site-1',
			extension_id: 'quiz-engine',
			tool: 'rules_get',
			arguments: {}
		});
		expect(readRes.isError).not.toBe(true);
		expect(postCalls).toHaveLength(1);
		expect(postCalls[0]?.url).toBe('https://demo.example/admin/quiz/api/ai-tools');

		// 2. Mutating tool stops at approval when awaitingApproval returns pending
		pendingApprovalResponse = { content: [{ type: 'text', text: JSON.stringify({ approval_required: true, approval_id: 'apv-1' }) }] };
		const pendingRes = await callTool.run(caller, {
			site_id: 'site-1',
			extension_id: 'quiz-engine',
			tool: 'visual_update',
			arguments: { css: '.gift-spin { animation-duration: 1.2s; }' }
		});
		const pendingBody = parseJson(pendingRes as { content: Array<{ type: string; text?: string }> });
		expect(pendingBody.approval_required).toBe(true);
		expect(postCalls).toHaveLength(1);

		// 3. Once approved, mutating tool routes to the section's dedicated endpoint
		pendingApprovalResponse = null;
		const writeRes = await callTool.run(caller, {
			site_id: 'site-1',
			extension_id: 'quiz-engine',
			tool: 'visual_update',
			arguments: { css: '.gift-spin { animation-duration: 1.2s; }' },
			approval_id: 'apv-1'
		});
		expect(writeRes.isError).not.toBe(true);
		expect(postCalls).toHaveLength(2);
		expect(postCalls[1]?.url).toBe('https://demo.example/admin/quiz/api/visual-tools');
	});

	it('merges publicRoutes and description discovered from satellite manifest', async () => {
		globalThis.fetch = vi.fn(async (input: string | URL | Request) => {
			const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
			if (url.endsWith('/admin/quiz/.well-known/lightframe-extension.json')) {
				return Response.json({
					apiVersion: 1,
					id: 'quiz-engine',
					description: 'Covers /questionnaire, /results and catalog administration.',
					publicRoutes: ['/questionnaire', '/results', '/account']
				});
			}
			if (url.endsWith('/admin/quiz/api/ai-tools') || url.endsWith('/admin/quiz/api/visual-tools')) {
				return Response.json({ tools: [] });
			}
			return new Response('not found', { status: 404 });
		}) as typeof fetch;

		const res = await listTool.run(caller, { site_id: 'site-1' });
		const body = parseJson(res as { content: Array<{ type: string; text?: string }> });
		const extensions = body.extensions as Array<{
			extension_id: string;
			description: string;
			public_routes: string[];
		}>;
		expect(extensions[0]?.description).toContain('/questionnaire');
		expect(extensions[0]?.public_routes).toEqual(['/questionnaire', '/results', '/account']);
	});
});
