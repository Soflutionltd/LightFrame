import { describe, expect, it } from 'vitest';
import {
	createLightFrameApiClient,
	defineExtensionManifest,
	requireLightFrameSession,
	serveExtensionManifest
} from './index.js';

describe('@lightframe/extension-sdk', () => {
	it('serves a valid apiVersion 1 manifest JSON response', async () => {
		const manifest = defineExtensionManifest({
			apiVersion: 1,
			id: 'booking-lite',
			name: 'Bookings',
			version: '1.0.0',
			description: 'Appointment slots.',
			author: 'MonApp',
			mode: 'satellite',
			permissions: ['collections:read', 'collections:write'],
			publicPreviewPath: '/book',
			aiToolsEndpoint: '/admin/bookings/api/ai-tools',
			screens: [
				{
					label: 'Bookings',
					path: '/admin/bookings',
					sections: [{ kind: 'catalog', label: 'Slots', path: '/admin/bookings' }]
				}
			]
		});
		const res = serveExtensionManifest(manifest);
		expect(res.status).toBe(200);
		expect(res.headers.get('x-content-type-options')).toBe('nosniff');
		expect(await res.json()).toEqual(manifest);
	});

	it('enforces LightFrame session cookie and minimum role via /api/linked/session', async () => {
		const noCookie = await requireLightFrameSession(new Request('https://site.example/admin/bookings'));
		expect(noCookie.ok).toBe(false);
		if (!noCookie.ok) expect(noCookie.response.status).toBe(401);

		const fakeFetch: typeof fetch = async (input, init) => {
			expect(String(input)).toBe('https://site.example/api/linked/session');
			expect((init?.headers as Record<string, string>).cookie).toBe('lf_session=abc');
			return new Response(
				JSON.stringify({
					user: { id: 'u1', email: 'editor@example.com' },
					site: { id: 's1', slug: 'demo', name: 'Demo' },
					role: 'editor'
				}),
				{ status: 200 }
			);
		};

		const ok = await requireLightFrameSession(
			new Request('https://site.example/admin/bookings', { headers: { cookie: 'lf_session=abc' } }),
			{ minRole: 'editor', fetcher: fakeFetch }
		);
		expect(ok.ok).toBe(true);

		const denied = await requireLightFrameSession(
			new Request('https://site.example/admin/bookings', { headers: { cookie: 'lf_session=abc' } }),
			{ minRole: 'owner', fetcher: fakeFetch }
		);
		expect(denied.ok).toBe(false);
		if (!denied.ok) expect(denied.response.status).toBe(403);

		const mcpFetch: typeof fetch = async (input, init) => {
			expect(String(input)).toBe('https://site.example/api/linked/session');
			const headers = init?.headers as Record<string, string>;
			expect(headers.cookie).toBeUndefined();
			expect(headers['x-lightframe-assertion']).toBe('v1.payload.sig');
			return new Response(
				JSON.stringify({
					user: { id: 'u1', email: 'admin@example.com' },
					site: { id: 's1', slug: 'demo', name: 'Demo' },
					role: 'admin'
				}),
				{ status: 200 }
			);
		};
		const viaAssertion = await requireLightFrameSession(
			new Request('https://site.example/admin/bookings/api/ai-tools', {
				headers: { 'x-lightframe-assertion': 'v1.payload.sig' }
			}),
			{ minRole: 'admin', fetcher: mcpFetch }
		);
		expect(viaAssertion.ok).toBe(true);
	});

	it('calls LightFrame /api/v1 endpoints with bearer token', async () => {
		const fakeFetch: typeof fetch = async (input, init) => {
			expect(String(input)).toBe('https://site.example/api/v1/sites/s1/collections/c1/items');
			expect((init?.headers as Record<string, string>).authorization).toBe('Bearer lf_key');
			expect(JSON.parse(String(init?.body))).toEqual({ data: { title: 'Slot 1' }, status: 'published' });
			return new Response(JSON.stringify({ item: { id: 'i1' } }), { status: 201 });
		};
		const api = createLightFrameApiClient({
			origin: 'https://site.example/',
			apiKey: 'lf_key',
			siteId: 's1',
			fetcher: fakeFetch
		});
		const created = await api.createCollectionItem('c1', { title: 'Slot 1' });
		expect(created.item.id).toBe('i1');
	});
});
