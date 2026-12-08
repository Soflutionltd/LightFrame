import { beforeEach, describe, expect, it, vi } from 'vitest';

const instance = { mono: true, site: { id: 'site-a', user_id: 'alice' } as { id: string; user_id: string } | null };
const members = new Map<string, string>();

vi.mock('./site-loader.js', () => ({
	isSiteInstance: () => instance.mono,
	resolveAdminPrimarySite: async () => instance.site
}));

vi.mock('#lib/db/server.js', () => ({
	getServerDb: () => ({}),
	getServerD1: () => ({
		prepare: () => ({
			bind: (siteId: string, userId: string) => ({
				first: async () => {
					const role = members.get(`${siteId}:${userId}`);
					return role ? { role } : null;
				}
			})
		})
	})
}));

const { linkedSessionResponse } = await import('./linked-session');

const account = (id: string, extra: Record<string, unknown> = {}) => ({
	user: { id, email: `${id}@example.com`, name: id.toUpperCase(), twoFactorEnabled: true, ...extra }
});

async function read(locals: { user?: unknown }) {
	const response = await linkedSessionResponse(locals);
	const body = (await response.json()) as { user?: unknown; site?: unknown; role?: string; error?: string };
	return { status: response.status, cache: response.headers.get('cache-control'), body };
}

beforeEach(() => {
	instance.mono = true;
	instance.site = { id: 'site-a', user_id: 'alice' };
	members.clear();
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
});
