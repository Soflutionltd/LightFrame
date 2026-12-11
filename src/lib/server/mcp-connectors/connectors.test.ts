import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { D1Like } from '#lib/db/d1-adapter.js';
import {
	McpConnectorConfigError,
	deleteMcpConnector,
	listMcpConnectors,
	recordConnectorCheck,
	resolveMcpConnector,
	toggleMcpConnector,
	upsertMcpConnector,
	validateConnectorUrl
} from './store.js';
import { callRemoteMcpTool, listRemoteMcpTools, parseMcpHttpBody } from './client.js';

function createSqliteD1(): D1Like {
	const db = new DatabaseSync(':memory:');
	db.exec(readFileSync('migrations/0070_mcp_connectors.sql', 'utf8'));
	return {
		prepare(sql: string) {
			const stmt = db.prepare(sql);
			let bound: unknown[] = [];
			const api = {
				bind(...values: unknown[]) {
					bound = values;
					return api;
				},
				async first<T = unknown>() {
					return (stmt.get(...(bound as never[])) as T | undefined) ?? null;
				},
				async all<T = unknown>() {
					return { results: stmt.all(...(bound as never[])) as T[] };
				},
				async run() {
					const res = stmt.run(...(bound as never[]));
					return { meta: { changes: Number(res.changes) } };
				}
			};
			return api;
		}
	};
}

const APP_SECRET = 'test-connector-encryption-secret-0123456789';

describe('remote HTTP MCP connectors store & anti-SSRF', () => {
	it('blocks non-HTTPS, localhost, private IPv4/IPv6, cloud metadata, and URL credentials', () => {
		const blocked = [
			'http://mcp.example.com/mcp',
			'https://localhost/mcp',
			'https://127.0.0.1/mcp',
			'https://10.0.0.5/mcp',
			'https://172.16.0.1/mcp',
			'https://192.168.1.10/mcp',
			'https://169.254.169.254/latest/meta-data',
			'https://[::1]/mcp',
			'https://internal.local/mcp',
			'https://user:pass@mcp.example.com/mcp'
		];
		for (const url of blocked) {
			expect(() => validateConnectorUrl(url), url).toThrow(McpConnectorConfigError);
		}
		expect(validateConnectorUrl('https://mcp.supabase.com/mcp')).toBe('https://mcp.supabase.com/mcp');
	});

	it('encrypts secrets at rest in D1 and supports full lifecycle', async () => {
		const d1 = createSqliteD1();
		const created = await upsertMcpConnector(
			d1,
			{
				siteId: 'site-1',
				name: 'Supabase Prod',
				endpointUrl: 'https://mcp.supabase.com/mcp',
				secret: 'sbp_secret_token_9876',
				userId: 'user-1'
			},
			APP_SECRET
		);
		expect(created.slug).toBe('supabase-prod');
		expect(created.hasSecret).toBe(true);
		expect(created.secretHint).toBe('...9876');

		const resolved = await resolveMcpConnector(d1, 'site-1', 'supabase-prod', APP_SECRET);
		expect(resolved?.secret).toBe('sbp_secret_token_9876');

		await recordConnectorCheck(d1, 'site-1', created.id, { ok: true, toolCount: 12 });
		await toggleMcpConnector(d1, 'site-1', created.id, false);
		expect(await listMcpConnectors(d1, 'site-1', true)).toHaveLength(0);
		const all = await listMcpConnectors(d1, 'site-1', false);
		expect(all[0]?.toolCount).toBe(12);
		expect(all[0]?.lastStatus).toBe('ok');

		await deleteMcpConnector(d1, 'site-1', created.id);
		expect(await listMcpConnectors(d1, 'site-1', false)).toHaveLength(0);
	});
});

describe('remote MCP Streamable HTTP client', () => {
	it('parses both JSON and SSE streams and executes tools/list and tools/call', async () => {
		const sse = parseMcpHttpBody(
			'event: message\ndata: {"jsonrpc":"2.0","id":2,"result":{"tools":[{"name":"ping"}]}}\n\n',
			'text/event-stream; charset=utf-8'
		);
		expect((sse.result as { tools: Array<{ name: string }> }).tools[0]?.name).toBe('ping');

		const fetcher = (async (_url: string | URL | Request, init?: RequestInit) => {
			const payload = JSON.parse(String(init?.body ?? '{}')) as { method?: string; id?: number };
			if (payload.method === 'initialize') {
				return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-03-26' } }), {
					status: 200,
					headers: { 'content-type': 'application/json', 'mcp-session-id': 'sess-42' }
				});
			}
			if (payload.method === 'notifications/initialized') {
				return new Response('', { status: 202 });
			}
			if (payload.method === 'tools/list') {
				return new Response(
					'event: message\ndata: {"jsonrpc":"2.0","id":2,"result":{"tools":[{"name":"list_tables","description":"List tables","inputSchema":{"type":"object"},"annotations":{"readOnlyHint":true}}]}}\n\n',
					{ status: 200, headers: { 'content-type': 'text/event-stream' } }
				);
			}
			if (payload.method === 'tools/call') {
				return Response.json({
					jsonrpc: '2.0',
					id: 3,
					result: { content: [{ type: 'text', text: 'orders, products' }], isError: false }
				});
			}
			return new Response('unexpected', { status: 400 });
		}) as typeof fetch;

		const connector = {
			id: 'c1',
			siteId: 'site-1',
			slug: 'supabase',
			name: 'Supabase',
			endpointUrl: 'https://mcp.supabase.com/mcp',
			authHeader: 'Authorization',
			authPrefix: 'Bearer',
			hasSecret: true,
			secretHint: '...1234',
			secret: 'tok-1234',
			enabled: true,
			lastStatus: null,
			lastError: null,
			lastCheckedAt: null,
			toolCount: 0,
			createdBy: null,
			createdAt: '',
			updatedAt: ''
		};

		const tools = await listRemoteMcpTools(connector, fetcher);
		expect(tools).toHaveLength(1);
		expect(tools[0]?.name).toBe('list_tables');
		expect(tools[0]?.readOnly).toBe(true);

		const call = await callRemoteMcpTool(connector, 'list_tables', {}, fetcher);
		expect(call.ok).toBe(true);
		expect(call.content).toEqual([{ type: 'text', text: 'orders, products' }]);
	});
});
