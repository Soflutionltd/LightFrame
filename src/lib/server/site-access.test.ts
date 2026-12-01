import { beforeEach, describe, expect, it, vi } from 'vitest';

const sites = new Map<string, { id: string; user_id: string; slug: string }>();
const pages = new Map<string, { id: string; site_id: string }>();
const members = new Map<string, string>();
/** Sites ouverts aux assistants : `site:compte:assistant`. */
const grants = new Set<string>();

vi.mock('#lib/db/server.js', () => ({
	getServerDb: () => ({
		getSite: async (id: string) => sites.get(id) ?? null,
		getPage: async (id: string) => pages.get(id) ?? null
	}),
	getServerD1: () => ({
		prepare: (query: string) => ({
			bind: (siteId: string, userId: string, clientId?: string) => ({
				first: async () => {
					if (query.includes('assistant_site_grants')) return grants.has(`${siteId}:${userId}:${clientId}`) ? { found: 1 } : null;
					const role = members.get(`${siteId}:${userId}`);
					return role ? { role } : null;
				}
			})
		})
	})
}));

const { requirePageAccess, requireSiteAccess, roleAtLeast } = await import('./site-access');

const as = (id?: string) => ({ locals: { user: id ? { id } : undefined } });
/** Appel d'un assistant IA (serveur MCP) au nom du compte `id`. */
const viaAssistant = (id: string, clientId: string) => ({ locals: { user: { id }, assistant: { clientId } } });

async function status(promise: Promise<unknown>): Promise<number> {
	try {
		await promise;
		return 200;
	} catch (e) {
		return (e as { status?: number }).status ?? 500;
	}
}

beforeEach(() => {
	sites.clear();
	pages.clear();
	members.clear();
	grants.clear();
	sites.set('site-a', { id: 'site-a', user_id: 'alice', slug: 'a' });
	pages.set('page-a', { id: 'page-a', site_id: 'site-a' });
});

describe('accès aux sites', () => {
	it('ordonne les rôles', () => {
		expect(roleAtLeast('owner', 'admin')).toBe(true);
		expect(roleAtLeast('editor', 'editor')).toBe(true);
		expect(roleAtLeast('author', 'editor')).toBe(false);
	});

	it('refuse un visiteur non connecté', async () => {
		expect(await status(requireSiteAccess(as(), 'site-a'))).toBe(401);
	});

	it('cache le site à un compte sans rôle', async () => {
		expect(await status(requireSiteAccess(as('mallory'), 'site-a'))).toBe(404);
		expect(await status(requirePageAccess(as('mallory'), 'page-a'))).toBe(404);
	});

	it('donne tous les droits au propriétaire', async () => {
		const access = await requireSiteAccess(as('alice'), 'site-a', 'owner');
		expect(access.role).toBe('owner');
	});

	it('applique le rôle d’un membre', async () => {
		members.set('site-a:bob', 'author');
		expect(await status(requirePageAccess(as('bob'), 'page-a', 'author'))).toBe(200);
		expect(await status(requirePageAccess(as('bob'), 'page-a', 'editor'))).toBe(403);
	});

	it('ignore un rôle inconnu en base', async () => {
		members.set('site-a:eve', 'superadmin');
		expect(await status(requireSiteAccess(as('eve'), 'site-a'))).toBe(404);
	});

	it('répond 404 pour un site ou une page inexistants', async () => {
		expect(await status(requireSiteAccess(as('alice'), 'nope'))).toBe(404);
		expect(await status(requirePageAccess(as('alice'), 'nope'))).toBe(404);
	});
});

describe('accès d’un assistant IA', () => {
	it('ne voit pas un site que personne ne lui a ouvert, même avec le rôle de propriétaire', async () => {
		expect(await status(requireSiteAccess(viaAssistant('alice', 'claude'), 'site-a'))).toBe(404);
		expect(await status(requirePageAccess(viaAssistant('alice', 'claude'), 'page-a'))).toBe(404);
	});

	it('agit sur un site qui lui est ouvert, avec le rôle du compte', async () => {
		grants.add('site-a:alice:claude');
		expect((await requireSiteAccess(viaAssistant('alice', 'claude'), 'site-a', 'owner')).role).toBe('owner');
		expect(await status(requirePageAccess(viaAssistant('alice', 'claude'), 'page-a'))).toBe(200);
	});

	it('un site ouvert à un assistant ne l’est pas à un autre assistant du même compte', async () => {
		grants.add('site-a:alice:claude');
		expect(await status(requireSiteAccess(viaAssistant('alice', 'cursor'), 'site-a'))).toBe(404);
	});

	it('un accès ouvert ne remplace pas le rôle : sans rôle, le site reste caché', async () => {
		grants.add('site-a:mallory:claude');
		expect(await status(requireSiteAccess(viaAssistant('mallory', 'claude'), 'site-a'))).toBe(404);
	});

	it('garde le rôle minimal exigé', async () => {
		members.set('site-a:bob', 'author');
		grants.add('site-a:bob:claude');
		expect(await status(requireSiteAccess(viaAssistant('bob', 'claude'), 'site-a', 'editor'))).toBe(403);
	});
});
