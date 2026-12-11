import { beforeEach, describe, expect, it, vi } from 'vitest';

const instance = { mono: true, site: { id: 'site-a', user_id: 'alice' } as { id: string; user_id: string } | null };
const members = new Map<string, string>();
const grants = new Set<string>();
const TEST_SECRET = 'linked-session-test-secret-value';

vi.mock('./platform.js', () => ({
	getEnvString: (key: string) => (key === 'BETTER_AUTH_SECRET' ? TEST_SECRET : '')
}));

vi.mock('./site-loader.js', () => ({
	isSiteInstance: () => instance.mono,
	resolveAdminPrimarySite: async () => instance.site
}));

vi.mock('#lib/db/server.js', () => ({
	getServerDb: () => ({}),
	getServerD1: () => ({
		prepare: (sql: string) => ({
			bind: (...args: unknown[]) => ({
				first: async () => {
					if (sql.includes('assistant_site_grants')) {
						const [siteId, userId, clientId] = args as [string, string, string];
						return grants.has(`${siteId}:${userId}:${clientId}`) ? { found: 1 } : null;
					}
					const [siteId, userId] = args as [string, string];
					const role = members.get(`${siteId}:${userId}`);
					return role ? { role } : null;
				}
			})
		})
	})
}));

const { linkedSessionResponse } = await import('./linked-session');
const { LINKED_ASSERTION_HEADER, signLinkedAssertion } = await import('./linked-assertion');

const account = (id: string, extra: Record<string, unknown> = {}) => ({
	user: { id, email: `${id}@example.com`, name: id.toUpperCase(), twoFactorEnabled: true, ...extra }
});

async function read(locals: { user?: unknown }, request?: Pick<Request, 'headers'>) {
	const response = await linkedSessionResponse(locals, request);
	const body = (await response.json()) as { user?: unknown; site?: unknown; role?: string; via?: string; error?: string };
	return { status: response.status, cache: response.headers.get('cache-control'), body };
}

beforeEach(() => {
	instance.mono = true;
	instance.site = { id: 'site-a', user_id: 'alice' };
	members.clear();
	grants.clear();
});

describe('GET /api/linked/session', () => {
	it('rend le compte, le site de l’instance et le rôle du propriétaire', async () => {
		expect(await read(account('alice'))).toEqual({
			status: 200,
			cache: 'no-store',
			body: { user: { id: 'alice', email: 'alice@example.com', name: 'ALICE' }, site: { id: 'site-a' }, role: 'owner' }
		});
	});

	it('rend le rôle d’un membre du site', async () => {
		for (const role of ['admin', 'editor', 'author']) {
			members.set('site-a:bob', role);
			const { status, body } = await read(account('bob'));
			expect(status).toBe(200);
			expect(body.role).toBe(role);
		}
	});

	it('ne rend rien d’autre du compte que son identifiant, son e-mail et son nom', async () => {
		const { body } = await read(account('alice', { name: null, locale: 'fr', twoFactorEnabled: true, banned: false }));
		expect(body.user).toEqual({ id: 'alice', email: 'alice@example.com', name: null });
	});

	it('répond 401 sans session', async () => {
		expect(await read({})).toEqual({ status: 401, cache: 'no-store', body: { error: 'unauthenticated' } });
		expect((await read({ user: null })).status).toBe(401);
		expect((await read({ user: { email: 'x@example.com' } })).status).toBe(401);
	});

	it('répond 403 à un compte sans rôle sur le site', async () => {
		expect(await read(account('mallory'))).toEqual({ status: 403, cache: 'no-store', body: { error: 'forbidden' } });
		members.set('site-a:mallory', 'superuser');
		expect((await read(account('mallory'))).status).toBe(403);
	});

	it('répond 403 tant que la double authentification n’est pas activée, même au propriétaire', async () => {
		for (const twoFactorEnabled of [false, null, undefined, 'true']) {
			expect(await read(account('alice', { twoFactorEnabled }))).toEqual({
				status: 403,
				cache: 'no-store',
				body: { error: 'forbidden' }
			});
		}
	});

	it('répond 404 hors instance mono-site, avec ou sans session', async () => {
		instance.mono = false;
		expect(await read(account('alice'))).toEqual({ status: 404, cache: 'no-store', body: { error: 'not_found' } });
		expect((await read({})).status).toBe(404);
	});

	it('répond 404 quand l’instance n’a pas encore de site', async () => {
		instance.site = null;
		expect(await read(account('alice'))).toEqual({ status: 404, cache: 'no-store', body: { error: 'not_found' } });
	});

	it('valide une assertion MCP signée avec grant actif et rôle sur le site', async () => {
		grants.add('site-a:alice:claude-client');
		const token = await signLinkedAssertion(
			{ userId: 'alice', email: 'alice@example.com', siteId: 'site-a', clientId: 'claude-client' },
			TEST_SECRET
		);
		const req = { headers: new Headers({ [LINKED_ASSERTION_HEADER]: token }) };
		expect(await read({}, req)).toEqual({
			status: 200,
			cache: 'no-store',
			body: {
				user: { id: 'alice', email: 'alice@example.com', name: null },
				site: { id: 'site-a' },
				role: 'owner',
				via: 'mcp'
			}
		});
	});

	it('refuse une assertion MCP sans grant actif, pour un autre site ou mal signée', async () => {
		const token = await signLinkedAssertion(
			{ userId: 'alice', email: 'alice@example.com', siteId: 'site-a', clientId: 'claude-client' },
			TEST_SECRET
		);
		// Grant absent
		expect((await read({}, { headers: new Headers({ [LINKED_ASSERTION_HEADER]: token }) })).status).toBe(403);

		// Autre site
		grants.add('site-b:alice:claude-client');
		const wrongSite = await signLinkedAssertion(
			{ userId: 'alice', email: 'alice@example.com', siteId: 'site-b', clientId: 'claude-client' },
			TEST_SECRET
		);
		expect((await read({}, { headers: new Headers({ [LINKED_ASSERTION_HEADER]: wrongSite }) })).status).toBe(403);

		// Mauvaise signature
		expect((await read({}, { headers: new Headers({ [LINKED_ASSERTION_HEADER]: 'bad.token' }) })).status).toBe(401);
	});
});
