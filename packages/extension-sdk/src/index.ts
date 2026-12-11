/**
 * @lightframe/extension-sdk — Zero-dependency toolkit for external LightFrame extensions.
 *
 * Works on Cloudflare Workers, Node.js, Deno, and Bun.
 * Lets external extensions:
 *  1. Declare and serve `/.well-known/lightframe-extension.json` (apiVersion: 1).
 *  2. Verify the signed-in LightFrame admin user & role via `GET /api/linked/session`.
 *  3. Read and write site content & custom collections through LightFrame `/api/v1`.
 */

export type LightFrameSiteRole = 'author' | 'editor' | 'admin' | 'owner';

export type LightFramePermission =
	| 'pages:read'
	| 'pages:write'
	| 'posts:read'
	| 'posts:write'
	| 'collections:read'
	| 'collections:write'
	| 'media:read'
	| 'media:write'
	| 'site:read'
	| 'shop:read'
	| 'shop:write'
	| 'payments:manage'
	| 'subscriptions:read'
	| 'subscriptions:write'
	| 'events:subscribe'
	| 'events:emit';

export type ExtensionSectionKind = 'content' | 'catalog' | 'visual' | 'engine';

export interface ExtensionSection {
	kind: ExtensionSectionKind;
	label: string;
	path: string;
	aiToolsEndpoint?: string;
}

export interface ExtensionScreen {
	label: string;
	path: string;
	sidebar?: boolean;
	aiToolsEndpoint?: string;
	publicPreviewPath?: string;
	publicRoutes?: string[];
	sections?: ExtensionSection[];
}

export interface LightFrameExtensionManifest {
	apiVersion: 1;
	id: string;
	name: string;
	version: string;
	description: string;
	author: string;
	mode: 'compiled' | 'satellite';
	minCoreVersion?: string;
	tablePrefix?: string;
	permissions: LightFramePermission[];
	entry?: string;
	screens?: ExtensionScreen[];
	aiToolsEndpoint?: string;
	publicPreviewPath?: string;
	publicRoutes?: string[];
	sections?: ExtensionSection[];
}

export interface LightFrameSession {
	user: { id: string; email: string; name?: string | null };
	site: { id: string; slug: string; name: string };
	role: LightFrameSiteRole;
}

const ROLE_ORDER: Record<LightFrameSiteRole, number> = {
	author: 1,
	editor: 2,
	admin: 3,
	owner: 4
};

export function roleAtLeast(role: LightFrameSiteRole, minimum: LightFrameSiteRole): boolean {
	return ROLE_ORDER[role] >= ROLE_ORDER[minimum];
}

/** Type-safe helper to define a LightFrame extension manifest (`apiVersion: 1`). */
export function defineExtensionManifest(manifest: LightFrameExtensionManifest): LightFrameExtensionManifest {
	return manifest;
}

/** Serves `/.well-known/lightframe-extension.json` with safe headers. */
export function serveExtensionManifest(manifest: LightFrameExtensionManifest): Response {
	return new Response(JSON.stringify(manifest, null, 2), {
		status: 200,
		headers: {
			'content-type': 'application/json; charset=utf-8',
			'cache-control': 'no-store',
			'x-content-type-options': 'nosniff'
		}
	});
}

/**
 * Verifies the active LightFrame admin session (cookie + mandatory 2FA) on a satellite Worker
 * mounted on the same host as LightFrame.
 */
export async function requireLightFrameSession(
	request: Request,
	options: {
		minRole?: LightFrameSiteRole;
		origin?: string;
		fetcher?: typeof fetch;
	} = {}
): Promise<{ ok: true; session: LightFrameSession } | { ok: false; response: Response }> {
	const origin = options.origin ?? new URL(request.url).origin;
	const fetcher = options.fetcher ?? fetch;
	const cookie = request.headers.get('cookie') ?? '';
	const assertion = request.headers.get('x-lightframe-assertion') ?? '';
	if (!cookie && !assertion) {
		return {
			ok: false,
			response: new Response(JSON.stringify({ error: 'Authentication required.' }), {
				status: 401,
				headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
			})
		};
	}

	const headers: Record<string, string> = { accept: 'application/json', 'cache-control': 'no-cache' };
	if (cookie) headers.cookie = cookie;
	if (assertion) headers['x-lightframe-assertion'] = assertion;

	const res = await fetcher(`${origin}/api/linked/session`, { headers });
	if (!res.ok) {
		return {
			ok: false,
			response: new Response(JSON.stringify({ error: 'LightFrame session rejected.' }), {
				status: res.status === 403 ? 403 : 401,
				headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
			})
		};
	}

	const session = (await res.json()) as LightFrameSession;
	const minRole = options.minRole ?? 'author';
	if (!session?.role || !roleAtLeast(session.role, minRole)) {
		return {
			ok: false,
			response: new Response(JSON.stringify({ error: `Role "${minRole}" required.` }), {
				status: 403,
				headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
			})
		};
	}

	return { ok: true, session };
}

/** Lightweight client for LightFrame's versioned REST API (`/api/v1`). */
export function createLightFrameApiClient(options: {
	origin: string;
	apiKey: string;
	siteId: string;
	fetcher?: typeof fetch;
}) {
	const base = options.origin.replace(/\/+$/, '');
	const fetcher = options.fetcher ?? fetch;

	async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
		const response = await fetcher(`${base}/api/v1/sites/${encodeURIComponent(options.siteId)}${path}`, {
			...init,
			headers: {
				authorization: `Bearer ${options.apiKey}`,
				accept: 'application/json',
				...(init.body ? { 'content-type': 'application/json' } : {}),
				...(init.headers ?? {})
			}
		});
		if (!response.ok) {
			throw new Error(`LightFrame API error (${response.status}): ${await response.text()}`);
		}
		return (await response.json()) as T;
	}

	return {
		listCollections: () => call<{ collections: Array<Record<string, unknown>> }>('/collections'),
		getCollection: (collectionId: string) =>
			call<{ collection: Record<string, unknown>; items: Array<Record<string, unknown>> }>(
				`/collections/${encodeURIComponent(collectionId)}`
			),
		createCollectionItem: (
			collectionId: string,
			data: Record<string, unknown>,
			status: 'draft' | 'published' = 'published'
		) =>
			call<{ item: Record<string, unknown> }>(`/collections/${encodeURIComponent(collectionId)}/items`, {
				method: 'POST',
				body: JSON.stringify({ data, status })
			}),
		listPages: () => call<{ pages: Array<Record<string, unknown>> }>('/pages')
	};
}
