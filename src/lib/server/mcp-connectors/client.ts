/**
 * LIGHTFRAME — Client léger MCP Streamable HTTP (JSON-RPC 2.0 + SSE).
 *
 * Compatible Cloudflare Workers et Node.js, sans dépendance externe :
 *  - appelle directement l'URL HTTPS configurée par l'administrateur du site,
 *  - refuse toute redirection HTTP (`redirect: 'error'`) pour empêcher un contournement SSRF,
 *  - borne le délai (10 s) et la taille de réponse (256 Ko).
 */
import type { ResolvedSiteMcpConnector } from './store.js';

const REQUEST_TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 256_000;
const MAX_TOOLS_RETURNED = 100;

export interface RemoteMcpTool {
	name: string;
	description: string;
	inputSchema: Record<string, unknown>;
	readOnly: boolean;
}

export interface RemoteMcpCallResult {
	ok: boolean;
	content?: unknown;
	isError?: boolean;
	error?: string;
}

interface JsonRpcResponse {
	jsonrpc?: string;
	id?: number | string | null;
	result?: unknown;
	error?: { code?: number; message?: string; data?: unknown };
}

function buildConnectorHeaders(
	connector: Pick<ResolvedSiteMcpConnector, 'authHeader' | 'authPrefix' | 'secret'>,
	sessionId?: string | null
): Record<string, string> {
	const headers: Record<string, string> = {
		'content-type': 'application/json',
		accept: 'application/json, text/event-stream'
	};
	if (connector.secret) {
		const value = connector.authPrefix ? `${connector.authPrefix} ${connector.secret}` : connector.secret;
		headers[connector.authHeader] = value;
	}
	if (sessionId) {
		headers['mcp-session-id'] = sessionId;
	}
	return headers;
}

/** Extrait la réponse JSON-RPC depuis un corps `application/json` ou `text/event-stream` (SSE). */
export function parseMcpHttpBody(rawText: string, contentType: string): JsonRpcResponse {
	if (contentType.toLowerCase().includes('text/event-stream')) {
		const lines = rawText.split(/\r?\n/);
		let dataLines: string[] = [];
		let lastParsed: JsonRpcResponse | null = null;
		const flush = () => {
			if (dataLines.length === 0) return;
			const joined = dataLines.join('\n').trim();
			dataLines = [];
			if (!joined || joined === '[DONE]') return;
			try {
				const parsed = JSON.parse(joined) as JsonRpcResponse;
				if (parsed && typeof parsed === 'object') lastParsed = parsed;
			} catch {
				// Ignore non-JSON SSE chunks
			}
		};
		for (const line of lines) {
			if (line.startsWith('data:')) {
				dataLines.push(line.slice(5).trimStart());
			} else if (line.trim() === '') {
				flush();
			}
		}
		flush();
		if (lastParsed) return lastParsed;
		throw new Error('Remote MCP server returned an empty or unreadable SSE stream.');
	}

	const parsed = JSON.parse(rawText) as JsonRpcResponse;
	if (!parsed || typeof parsed !== 'object') {
		throw new Error('Remote MCP server returned invalid JSON.');
	}
	return parsed;
}

async function readBoundedText(response: Response): Promise<string> {
	const text = await response.text();
	if (text.length > MAX_RESPONSE_BYTES) {
		throw new Error(`Remote MCP response exceeded ${MAX_RESPONSE_BYTES} bytes.`);
	}
	return text;
}

async function sendRpc(
	connector: ResolvedSiteMcpConnector,
	payload: Record<string, unknown>,
	sessionId: string | null,
	fetcher: typeof fetch
): Promise<{ body: JsonRpcResponse; sessionId: string | null }> {
	const signal = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(REQUEST_TIMEOUT_MS) : undefined;
	const response = await fetcher(connector.endpointUrl, {
		method: 'POST',
		headers: buildConnectorHeaders(connector, sessionId),
		body: JSON.stringify(payload),
		redirect: 'error',
		...(signal ? { signal } : {})
	});

	const nextSessionId = response.headers.get('mcp-session-id') ?? sessionId;
	const contentType = response.headers.get('content-type') ?? '';
	const rawText = await readBoundedText(response);

	if (!response.ok) {
		throw new Error(`Remote MCP HTTP ${response.status}${rawText ? `: ${rawText.slice(0, 180)}` : ''}`);
	}
	if (!rawText.trim()) {
		return { body: {}, sessionId: nextSessionId };
	}
	const body = parseMcpHttpBody(rawText, contentType);
	if (body.error) {
		throw new Error(body.error.message || `Remote MCP error (${body.error.code ?? 'unknown'})`);
	}
	return { body, sessionId: nextSessionId };
}

async function initializeSession(
	connector: ResolvedSiteMcpConnector,
	fetcher: typeof fetch
): Promise<string | null> {
	const initRes = await sendRpc(
		connector,
		{
			jsonrpc: '2.0',
			id: 1,
			method: 'initialize',
			params: {
				protocolVersion: '2025-03-26',
				capabilities: {},
				clientInfo: { name: 'lightframe', version: '1.0.0' }
			}
		},
		null,
		fetcher
	);

	// Best-effort notification `notifications/initialized` (certains serveurs MCP l'exigent)
	try {
		await sendRpc(
			connector,
			{ jsonrpc: '2.0', method: 'notifications/initialized' },
			initRes.sessionId,
			fetcher
		);
	} catch {
		// Ignore servers that reject notifications without id
	}

	return initRes.sessionId;
}

/** Découvre la liste des outils d'un serveur MCP distant HTTPS. */
export async function listRemoteMcpTools(
	connector: ResolvedSiteMcpConnector,
	fetcher: typeof fetch = fetch
): Promise<RemoteMcpTool[]> {
	const sessionId = await initializeSession(connector, fetcher);
	const res = await sendRpc(
		connector,
		{ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
		sessionId,
		fetcher
	);

	const rawTools = (res.body.result as { tools?: unknown } | undefined)?.tools;
	if (!Array.isArray(rawTools)) return [];

	const out: RemoteMcpTool[] = [];
	for (const entry of rawTools.slice(0, MAX_TOOLS_RETURNED)) {
		if (!entry || typeof entry !== 'object') continue;
		const item = entry as {
			name?: unknown;
			description?: unknown;
			inputSchema?: unknown;
			annotations?: { readOnlyHint?: unknown };
		};
		const name = typeof item.name === 'string' ? item.name.trim() : '';
		if (!name) continue;
		out.push({
			name,
			description: typeof item.description === 'string' ? item.description.slice(0, 400) : '',
			inputSchema:
				item.inputSchema && typeof item.inputSchema === 'object' && !Array.isArray(item.inputSchema)
					? (item.inputSchema as Record<string, unknown>)
					: { type: 'object', properties: {} },
			readOnly: item.annotations?.readOnlyHint === true
		});
	}
	return out;
}

/** Exécute un outil sur un serveur MCP distant HTTPS. */
export async function callRemoteMcpTool(
	connector: ResolvedSiteMcpConnector,
	toolName: string,
	args: Record<string, unknown>,
	fetcher: typeof fetch = fetch
): Promise<RemoteMcpCallResult> {
	const sessionId = await initializeSession(connector, fetcher);
	const res = await sendRpc(
		connector,
		{
			jsonrpc: '2.0',
			id: 3,
			method: 'tools/call',
			params: { name: toolName, arguments: args }
		},
		sessionId,
		fetcher
	);

	const result = res.body.result as { content?: unknown; isError?: unknown } | undefined;
	return {
		ok: result?.isError !== true,
		content: result?.content ?? result ?? null,
		isError: result?.isError === true
	};
}
