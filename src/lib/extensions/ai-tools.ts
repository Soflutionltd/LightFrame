/**
 * LIGHTFRAME — Generic AI tool contract for built-in and satellite extensions.
 *
 * Keeps the CMS core engine completely agnostic of vertical domain logic:
 * - Built-in extensions declare `aiTools()` in their own `src/lib/extensions/<id>/server.ts`.
 * - Satellite Worker extensions expose a same-origin JSON endpoint declared in
 *   `/.well-known/lightframe-extension.json` (`aiToolsEndpoint`, e.g. `/admin/catalogue/api/ai-tools`):
 *     GET  <endpoint> -> { tools: ExtensionAiToolDefinition[], contextSummary?: string }
 *     POST <endpoint> -> body { tool: string, arguments: Record<string, unknown> }
 *                     -> { ok: boolean, data?: unknown, error?: string, refreshHint?: string }
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import type { DatabaseAdapter } from '#lib/db/types.js';
import type { SiteRole } from '#lib/utils/site-roles.js';

export interface ExtensionAiToolDefinition {
	/** Stable identifier (alphanumeric + underscore/dash, max 64 chars). */
	name: string;
	/** Concise description shown to the LLM. */
	description: string;
	/** JSON Schema (object) describing expected tool arguments. */
	inputSchema: Record<string, unknown>;
	/** True when the tool writes/deletes data (triggers bulk confirmation guard). */
	mutating?: boolean;
}

export interface ExtensionAiToolContext {
	db: DatabaseAdapter;
	d1: D1Like;
	siteId: string;
	userId: string;
	role: SiteRole;
	origin: string;
}

export interface ExtensionAiToolCallResult {
	ok: boolean;
	data?: unknown;
	error?: string;
	/** Optional hint sent to the client UI (e.g. 'reload' or table name) after a mutation. */
	refreshHint?: string;
}

export interface ExtensionAiTool {
	definition: ExtensionAiToolDefinition;
	execute(args: Record<string, unknown>, ctx: ExtensionAiToolContext): Promise<ExtensionAiToolCallResult>;
}

export interface PendingExtensionToolAction {
	id: string;
	tool: string;
	arguments: Record<string, unknown>;
	summary: string;
}

const TOOL_NAME_RE = /^[a-z][a-z0-9_-]{1,63}$/i;
const SAME_HOST_PATH_RE = /^\/[!-~]{1,200}$/;
const MAX_SATELLITE_TOOLS = 24;

export function isSameHostToolEndpoint(path: string): boolean {
	if (!SAME_HOST_PATH_RE.test(path)) return false;
	if (path.startsWith('//') || path.includes('\\') || path.includes('//') || path.includes('..')) return false;
	try {
		const probe = new URL(path, 'https://satellite.invalid');
		return probe.origin === 'https://satellite.invalid' && `${probe.pathname}${probe.search}` === path;
	} catch {
		return false;
	}
}

export function sanitizeToolDefinitions(raw: unknown): ExtensionAiToolDefinition[] {
	if (!Array.isArray(raw)) return [];
	const out: ExtensionAiToolDefinition[] = [];
	const seen = new Set<string>();
	for (const entry of raw.slice(0, MAX_SATELLITE_TOOLS)) {
		if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
		const item = entry as Record<string, unknown>;
		const name = typeof item.name === 'string' ? item.name.trim() : '';
		const description = typeof item.description === 'string' ? item.description.trim() : '';
		if (!TOOL_NAME_RE.test(name) || !description || seen.has(name)) continue;
		const inputSchema =
			item.inputSchema && typeof item.inputSchema === 'object' && !Array.isArray(item.inputSchema)
				? (item.inputSchema as Record<string, unknown>)
				: { type: 'object', properties: {} };
		seen.add(name);
		out.push({
			name,
			description: description.slice(0, 400),
			inputSchema,
			mutating: item.mutating === true
		});
	}
	return out;
}

/**
 * Discovers tools exposed by a same-origin satellite Worker.
 * Forwards the caller's Cookie header so the satellite enforces its own session RBAC.
 */
export async function fetchSatelliteAiTools(
	origin: string,
	endpoint: string,
	cookieHeader: string | null,
	fetcher: typeof fetch = fetch,
	extraHeaders?: Record<string, string>
): Promise<{ tools: ExtensionAiToolDefinition[]; contextSummary: string }> {
	if (!isSameHostToolEndpoint(endpoint)) {
		return { tools: [], contextSummary: '' };
	}
	const url = new URL(endpoint, origin).toString();
	const headers: Record<string, string> = { accept: 'application/json', ...extraHeaders };
	if (cookieHeader) headers.cookie = cookieHeader;

	try {
		const res = await fetcher(url, { method: 'GET', headers });
		if (!res.ok) return { tools: [], contextSummary: '' };
		const body = (await res.json().catch(() => null)) as { tools?: unknown; contextSummary?: unknown } | null;
		const tools = sanitizeToolDefinitions(body?.tools);
		const contextSummary = typeof body?.contextSummary === 'string' ? body.contextSummary.slice(0, 2000) : '';
		return { tools, contextSummary };
	} catch {
		return { tools: [], contextSummary: '' };
	}
}

function sanitizePublicRoutes(raw: unknown): string[] {
	if (!Array.isArray(raw)) return [];
	const out: string[] = [];
	const seen = new Set<string>();
	for (const item of raw.slice(0, 16)) {
		if (typeof item !== 'string') continue;
		const trimmed = item.trim();
		if (trimmed && isSameHostToolEndpoint(trimmed) && !seen.has(trimmed)) {
			seen.add(trimmed);
			out.push(trimmed);
		}
	}
	return out;
}

/**
 * Resolves and fetches satellite AI tools automatically even when `configuredEndpoint`
 * was not explicitly saved in `sites.linked_screens`:
 * 1. Explicit `configuredEndpoint` (if provided)
 * 2. `<basePath>/.well-known/lightframe-extension.json` (`screens[].aiToolsEndpoint`, `publicRoutes`, `description`)
 * 3. Conventional `<basePath>/api/ai-tools`
 */
export async function discoverSatelliteAiTools(
	origin: string,
	screenPath: string,
	configuredEndpoint: string | undefined,
	cookieHeader: string | null,
	fetcher: typeof fetch = fetch,
	extraHeaders?: Record<string, string>
): Promise<{
	endpoint: string | null;
	tools: ExtensionAiToolDefinition[];
	contextSummary: string;
	publicRoutes: string[];
	publicPreviewPath: string | null;
	description: string | null;
}> {
	const candidates: string[] = [];
	const pushCandidate = (candidate: string | undefined) => {
		if (candidate && isSameHostToolEndpoint(candidate) && !candidates.includes(candidate)) {
			candidates.push(candidate);
		}
	};

	pushCandidate(configuredEndpoint);

	let publicRoutes: string[] = [];
	let publicPreviewPath: string | null = null;
	let description: string | null = null;

	const cleanPath = screenPath.split(/[?#]/, 1)[0]?.replace(/\/+$/, '') || '';
	if (cleanPath && isSameHostToolEndpoint(cleanPath)) {
		// Always try manifest discovery so publicRoutes, description and non-default endpoints stay fresh.
		const manifestPath = `${cleanPath}/.well-known/lightframe-extension.json`;
		if (isSameHostToolEndpoint(manifestPath)) {
			try {
				const res = await fetcher(new URL(manifestPath, origin).toString(), {
					method: 'GET',
					headers: { accept: 'application/json' }
				});
				if (res.ok) {
					const manifest = (await res.json().catch(() => null)) as {
						aiToolsEndpoint?: unknown;
						publicPreviewPath?: unknown;
						publicRoutes?: unknown;
						description?: unknown;
						screens?: unknown;
					} | null;
					if (typeof manifest?.description === 'string' && manifest.description.trim()) {
						description = manifest.description.trim().slice(0, 280);
					}
					if (typeof manifest?.publicPreviewPath === 'string' && isSameHostToolEndpoint(manifest.publicPreviewPath)) {
						publicPreviewPath = manifest.publicPreviewPath;
					}
					const manifestRoutes = sanitizePublicRoutes(manifest?.publicRoutes);
					if (manifestRoutes.length > 0) publicRoutes = manifestRoutes;

					if (Array.isArray(manifest?.screens)) {
						for (const item of manifest.screens) {
							if (!item || typeof item !== 'object') continue;
							const s = item as {
								path?: unknown;
								aiToolsEndpoint?: unknown;
								publicPreviewPath?: unknown;
								publicRoutes?: unknown;
							};
							if (s.path === screenPath) {
								if (typeof s.aiToolsEndpoint === 'string') pushCandidate(s.aiToolsEndpoint);
								if (typeof s.publicPreviewPath === 'string' && isSameHostToolEndpoint(s.publicPreviewPath)) {
									publicPreviewPath = s.publicPreviewPath;
								}
								const screenRoutes = sanitizePublicRoutes(s.publicRoutes);
								if (screenRoutes.length > 0) publicRoutes = screenRoutes;
							}
						}
					}
					if (typeof manifest?.aiToolsEndpoint === 'string') {
						pushCandidate(manifest.aiToolsEndpoint);
					}
				}
			} catch {
				// Best-effort auto-discovery; fall through to conventional endpoint.
			}
		}
		if (!configuredEndpoint) {
			pushCandidate(`${cleanPath}/api/ai-tools`);
		}
	}

	for (const candidate of candidates) {
		const discovered = await fetchSatelliteAiTools(origin, candidate, cookieHeader, fetcher, extraHeaders);
		if (discovered.tools.length > 0 || discovered.contextSummary) {
			return { endpoint: candidate, ...discovered, publicRoutes, publicPreviewPath, description };
		}
	}

	return { endpoint: configuredEndpoint ?? null, tools: [], contextSummary: '', publicRoutes, publicPreviewPath, description };
}

/**
 * Executes a single tool call on a same-origin satellite Worker.
 */
export async function callSatelliteAiTool(
	origin: string,
	endpoint: string,
	tool: string,
	args: Record<string, unknown>,
	cookieHeader: string | null,
	fetcher: typeof fetch = fetch,
	extraHeaders?: Record<string, string>
): Promise<ExtensionAiToolCallResult> {
	if (!isSameHostToolEndpoint(endpoint) || !TOOL_NAME_RE.test(tool)) {
		return { ok: false, error: 'Invalid satellite tool endpoint or tool name.' };
	}
	const url = new URL(endpoint, origin).toString();
	const headers: Record<string, string> = {
		'content-type': 'application/json',
		accept: 'application/json',
		...extraHeaders
	};
	if (cookieHeader) headers.cookie = cookieHeader;

	try {
		const res = await fetcher(url, {
			method: 'POST',
			headers,
			body: JSON.stringify({ tool, arguments: args })
		});
		const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
		if (!res.ok) {
			const err = typeof body?.error === 'string' ? body.error : `Satellite tool HTTP ${res.status}`;
			return { ok: false, error: err };
		}
		if (body && typeof body.ok === 'boolean') {
			return {
				ok: body.ok,
				data: body.data,
				error: typeof body.error === 'string' ? body.error : undefined,
				refreshHint: typeof body.refreshHint === 'string' ? body.refreshHint : undefined
			};
		}
		return { ok: true, data: body };
	} catch (error) {
		return { ok: false, error: error instanceof Error ? error.message : String(error) };
	}
}
