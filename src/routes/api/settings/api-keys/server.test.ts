import { beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:workers';
import { memoryD1 } from '../../../../test/memory-d1';

vi.mock('#lib/db/server.js', () => ({
	getServerDb: () => ({
		getSite: async (id: string) => (id === 'site-a' ? { id, user_id: 'alice' } : null)
	})
}));

const { POST } = await import('./+server');

type PostEvent = Parameters<typeof POST>[0];

async function create(body: unknown, userId: string | null = 'alice'): Promise<{ status: number; scopes?: string[]; siteId?: string | null }> {
	const event = {
		request: new Request('https://site.example/api/settings/api-keys', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body)
		}),
		locals: { user: userId ? { id: userId } : undefined }
	} as unknown as PostEvent;
	try {
		const response = await POST(event);
		const { key } = (await response.json()) as { key: { scopes: string[]; site_id: string | null } };
		return { status: response.status, scopes: key.scopes, siteId: key.site_id };
	} catch (error) {
		return { status: (error as { status?: number }).status ?? 500 };
	}
}

beforeEach(() => {
	env.CONTENT_DB = memoryD1(['0004_api_keys.sql']) as unknown as typeof env.CONTENT_DB;
});

describe('POST /api/settings/api-keys, clé d’envoi', () => {
	it('crée une clé d’envoi liée à un site, avec ce seul droit', async () => {
		expect(await create({ name: 'MonApp', siteId: 'site-a', scopes: ['appstats:write'] })).toEqual({
			status: 201,
			scopes: ['appstats:write'],
			siteId: 'site-a'
		});
	});

	it('refuse une clé d’envoi sans site, ou mêlée à un autre droit', async () => {
		expect((await create({ name: 'MonApp', scopes: ['appstats:write'] })).status).toBe(400);
		expect((await create({ name: 'MonApp', siteId: null, scopes: ['appstats:write'] })).status).toBe(400);
		expect((await create({ name: 'MonApp', siteId: 'site-a', scopes: ['appstats:write', 'pages:read'] })).status).toBe(400);
		expect((await create({ name: 'MonApp', siteId: 'site-a', scopes: ['appstats:write', '*'] })).status).toBe(400);
	});

	it('refuse le site d’un autre compte et l’appel sans session', async () => {
		expect((await create({ name: 'MonApp', siteId: 'site-b', scopes: ['appstats:write'] })).status).toBe(404);
		expect((await create({ name: 'MonApp', siteId: 'site-a', scopes: ['appstats:write'] }, null)).status).toBe(401);
	});

	it('garde la clé complète par défaut', async () => {
		expect(await create({ name: 'Agent' })).toEqual({ status: 201, scopes: ['*'], siteId: null });
	});
});
