import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Reroute } from '@sveltejs/kit/hooks';

type RerouteEvent = Parameters<Reroute>[0];

/** Module rechargé à chaque test : le mode de l'instance y est gardé en mémoire. */
async function loadReroute(): Promise<Reroute> {
	vi.resetModules();
	return (await import('./hooks')).reroute;
}

function instanceFetch(siteInstance: boolean) {
	return vi.fn(async () => Response.json({ siteInstance }));
}

function rerouteEvent(pathname: string, fetch: ReturnType<typeof vi.fn>): RerouteEvent {
	return { url: new URL(`https://site.example${pathname}`), fetch } as unknown as RerouteEvent;
}

describe('racine du site', () => {
	let reroute: Reroute;

	beforeEach(async () => {
		reroute = await loadReroute();
	});

	it('sert la vitrine produit sur une instance sans site', async () => {
		expect(await reroute(rerouteEvent('/', instanceFetch(false)))).toBe('/lf-product');
	});

	it('sert la page d’accueil du site sur une instance de site', async () => {
		expect(await reroute(rerouteEvent('/', instanceFetch(true)))).toBe('/');
		expect(await reroute(rerouteEvent('/en', instanceFetch(true)))).toBe('/');
	});

	it('ne lit le mode de l’instance qu’une fois', async () => {
		const fetch = instanceFetch(true);
		await reroute(rerouteEvent('/', fetch));
		await reroute(rerouteEvent('/', fetch));
		expect(fetch).toHaveBeenCalledTimes(1);
	});

	it('laisse la route racine répondre quand le mode est illisible, sans le retenir', async () => {
		const failing = vi.fn(async () => new Response('', { status: 500 }));
		expect(await reroute(rerouteEvent('/', failing))).toBe('/');
		expect(await reroute(rerouteEvent('/', instanceFetch(false)))).toBe('/lf-product');
	});

	it('lit le mode inscrit dans la page par le serveur, sans appel réseau', async () => {
		vi.stubGlobal('document', { documentElement: { dataset: { lfInstance: 'product' } } });
		try {
			const fetch = instanceFetch(true);
			expect(await reroute(rerouteEvent('/', fetch))).toBe('/lf-product');
			expect(fetch).not.toHaveBeenCalled();
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it('ne lit pas le mode pour les autres pages', async () => {
		const fetch = instanceFetch(false);
		expect(await reroute(rerouteEvent('/en/contact', fetch))).toBe('/contact');
		expect(await reroute(rerouteEvent('/contact', fetch))).toBeUndefined();
		expect(fetch).not.toHaveBeenCalled();
	});
});

describe('admin mono-site', () => {
	let reroute: Reroute;

	beforeEach(async () => {
		reroute = await loadReroute();
	});

	it('réécrit /admin sans appel réseau quand data-lf-site-id est présent sur html', async () => {
		vi.stubGlobal('document', {
			documentElement: { dataset: { lfInstance: 'site', lfSiteId: 'site_123' } }
		});
		try {
			const fetch = vi.fn();
			expect(await reroute(rerouteEvent('/admin', fetch))).toBe('/app/sites/site_123');
			expect(await reroute(rerouteEvent('/admin/', fetch))).toBe('/app/sites/site_123');
			expect(await reroute(rerouteEvent('/admin/pages', fetch))).toBe('/app/sites/site_123/pages');
			expect(fetch).not.toHaveBeenCalled();
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it('mémorise le siteId après le premier appel de repli à mono-admin-path', async () => {
		const fetch = vi.fn(async (input: URL | string) => {
			const pathname = new URL(String(input)).searchParams.get('pathname') ?? '/admin';
			const rest = pathname === '/admin' ? '' : pathname.slice('/admin'.length);
			return Response.json({ pathname: `/app/sites/site_abc${rest}` });
		});
		expect(await reroute(rerouteEvent('/admin/pages', fetch))).toBe('/app/sites/site_abc/pages');
		expect(await reroute(rerouteEvent('/admin/blog', fetch))).toBe('/app/sites/site_abc/blog');
		expect(fetch).toHaveBeenCalledTimes(1);
	});

	it('ne contacte pas mono-admin-path sur une instance produit', async () => {
		vi.stubGlobal('document', { documentElement: { dataset: { lfInstance: 'product' } } });
		try {
			const fetch = vi.fn();
			expect(await reroute(rerouteEvent('/admin/pages', fetch))).toBeUndefined();
			expect(fetch).not.toHaveBeenCalled();
		} finally {
			vi.unstubAllGlobals();
		}
	});
});
