import { describe, expect, it, vi } from 'vitest';

const mockPages = [
	{
		id: 'page-1',
		site_id: 'site-a',
		title: 'Accueil',
		slug: 'accueil',
		is_homepage: true,
		status: 'published',
		revision: 2,
		content: { blocks: [] },
		published_content: { blocks: [] },
		seo: {},
		created_at: '2026-01-01T00:00:00Z',
		updated_at: '2026-01-02T00:00:00Z'
	}
];

vi.mock('#lib/db/server.js', () => ({
	hasD1: () => true,
	getServerDb: () => ({
		getPages: async (siteId: string) => (siteId === 'site-a' ? mockPages : [])
	})
}));

vi.mock('#lib/server/site-access.js', () => ({
	requireSiteAccess: async (
		event: { locals?: { user?: { id: string } } },
		siteId: string
	) => {
		if (!event.locals?.user) {
			throw Object.assign(new Error('Unauthorized'), { status: 401 });
		}
		if (siteId !== 'site-a') {
			throw Object.assign(new Error('Forbidden'), { status: 403 });
		}
		return { site: { id: siteId, settings: {} }, role: 'owner' };
	}
}));

const { GET } = await import('./+server');

type GetEvent = Parameters<typeof GET>[0];

describe('GET /api/sites/:siteId/pages', () => {
	it('returns site pages with private no-store cache headers for an authorized user', async () => {
		const response = await GET({
			params: { siteId: 'site-a' },
			locals: { user: { id: 'alice' } },
			url: new URL('https://example.test/api/sites/site-a/pages')
		} as unknown as GetEvent);

		expect(response.status).toBe(200);
		expect(response.headers.get('cache-control')).toBe('private, no-store');
		const payload = (await response.json()) as { pages: typeof mockPages };
		expect(payload.pages).toHaveLength(1);
		expect(payload.pages[0].id).toBe('page-1');
	});

	it('rejects unauthenticated requests with 401', async () => {
		await expect(
			GET({
				params: { siteId: 'site-a' },
				locals: {},
				url: new URL('https://example.test/api/sites/site-a/pages')
			} as unknown as GetEvent)
		).rejects.toMatchObject({ status: 401 });
	});

	it('rejects unauthorized sites with 403', async () => {
		await expect(
			GET({
				params: { siteId: 'site-other' },
				locals: { user: { id: 'alice' } },
				url: new URL('https://example.test/api/sites/site-other/pages')
			} as unknown as GetEvent)
		).rejects.toMatchObject({ status: 403 });
	});
});
