import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('#lib/db/server.js', () => ({ getServerD1: vi.fn(), getServerDb: vi.fn() }));
vi.mock('#lib/server/site-loader.js', () => ({ isSiteInstance: vi.fn() }));

import { checkDomainHealth, publicHostname } from './domain-health';
import type { DomainHealthCheck } from '#lib/types/domains.js';

const now = new Date('2026-12-04T10:00:00Z');
const RDAP_SERVER = 'https://rdap.registre-exemple.test/';
const TYPE_CODES: Record<string, number> = { A: 1, CNAME: 5, AAAA: 28 };

type Site = { status: number; finalHost?: string } | 'down' | 'timeout';

interface World {
	/** Enregistrements publics : nom, puis type (A, AAAA, CNAME). */
	dns?: Record<string, Record<string, string[]>>;
	dnsStatus?: number;
	sites?: Record<string, Site>;
	/** Domaines connus du registre, avec leur date d'expiration. */
	registry?: Record<string, string | null>;
	extensions?: string[];
}

function jsonResponse(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

/** fetch simulé : DNS sur HTTPS, annuaire de l'IANA, registre RDAP et sites. */
function stubFetch(world: World) {
	const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
		const url = new URL(String(input));
		if (url.hostname === 'cloudflare-dns.com') {
			if (world.dnsStatus) return new Response('', { status: world.dnsStatus });
			const name = url.searchParams.get('name') ?? '';
			const type = url.searchParams.get('type') ?? '';
			const values = world.dns?.[name]?.[type] ?? [];
			return jsonResponse({ Status: 0, Answer: values.map((data) => ({ type: TYPE_CODES[type], data })) });
		}
		if (url.hostname === 'data.iana.org') {
			return jsonResponse({ services: [[world.extensions ?? ['com', 'fr'], [RDAP_SERVER]]] });
		}
		if (url.href.startsWith(RDAP_SERVER)) {
			const name = decodeURIComponent(url.pathname.split('/').at(-1) ?? '');
			if (!world.registry || !(name in world.registry)) return new Response('', { status: 404 });
			const expiresAt = world.registry[name];
			return jsonResponse({
				events: expiresAt ? [{ eventAction: 'expiration', eventDate: expiresAt }] : [],
				entities: [{ roles: ['registrar'], vcardArray: ['vcard', [['fn', {}, 'text', 'Registraire Exemple']]] }]
			});
		}
		const site = world.sites?.[url.hostname];
		if (!site || site === 'down') throw new TypeError('fetch failed');
		if (site === 'timeout') throw new DOMException('The operation timed out.', 'TimeoutError');
		const response = new Response('<p>ok</p>', { status: site.status });
		Object.defineProperty(response, 'url', { value: `https://${site.finalHost ?? url.hostname}/` });
		return response;
	});
	vi.stubGlobal('fetch', fetchMock);
	return fetchMock;
}

function byKind(checks: DomainHealthCheck[]) {
	return Object.fromEntries(checks.map((check) => [check.kind, check]));
}

const inOneYear = '2027-12-01T00:00:00Z';

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('publicHostname', () => {
	const request = new URL('https://galerie-exemple.fr/app/sites/s1/domain');

	it("prend l'adresse publique enregistrée pour le site avant celle de la requête", () => {
		expect(publicHostname({ custom_domain: 'https://www.galerie-exemple.fr/' }, request)).toEqual({ hostname: 'www.galerie-exemple.fr', source: 'site' });
	});

	it("prend l'adresse de la requête sans adresse enregistrée", () => {
		expect(publicHostname({ custom_domain: undefined }, request)).toEqual({ hostname: 'galerie-exemple.fr', source: 'request' });
	});

	it('ignore les adresses locales ou privées', () => {
		expect(publicHostname({ custom_domain: 'localhost' }, request)).toEqual({ hostname: 'galerie-exemple.fr', source: 'request' });
		expect(publicHostname({ custom_domain: undefined }, new URL('http://localhost:5195/app'))).toBeNull();
		expect(publicHostname({ custom_domain: undefined }, new URL('http://192.168.1.20/app'))).toBeNull();
	});
});

describe('checkDomainHealth', () => {
	it('domaine en bonne santé : DNS, HTTPS, www redirigé et expiration lointaine', async () => {
		stubFetch({
			dns: {
				'galerie-exemple.fr': { A: ['104.21.0.1'], AAAA: ['2606:4700::1'] },
				'www.galerie-exemple.fr': { CNAME: ['galerie-exemple.fr'], A: ['104.21.0.1'] }
			},
			sites: { 'galerie-exemple.fr': { status: 200 }, 'www.galerie-exemple.fr': { status: 200, finalHost: 'galerie-exemple.fr' } },
			registry: { 'galerie-exemple.fr': inOneYear }
		});
		const health = await checkDomainHealth('galerie-exemple.fr', now);
		expect(health.hostname).toBe('galerie-exemple.fr');
		expect(health.checkedAt).toBe(now.toISOString());
		const checks = byKind(health.checks);
		expect(checks.dns).toMatchObject({ code: 'dns_ok', level: 'ok', params: { addresses: ['104.21.0.1', '2606:4700::1'], alias: null } });
		expect(checks.https).toMatchObject({ code: 'https_ok', level: 'ok', params: { status: 200 } });
		expect(checks.www).toMatchObject({ code: 'www_redirect', level: 'ok', params: { from: 'www.galerie-exemple.fr', to: 'galerie-exemple.fr' } });
		expect(checks.expiry).toMatchObject({ code: 'expiry_ok', level: 'ok', params: { date: inOneYear, registrar: 'Registraire Exemple' } });
		expect(health.checks.map((check) => check.kind)).toEqual(['dns', 'https', 'www', 'expiry']);
	});

	it('la racine qui renvoie vers www compte comme une redirection réussie', async () => {
		stubFetch({
			dns: { 'galerie-exemple.fr': { A: ['104.21.0.1'] }, 'www.galerie-exemple.fr': { A: ['104.21.0.1'] } },
			sites: { 'galerie-exemple.fr': { status: 200, finalHost: 'www.galerie-exemple.fr' }, 'www.galerie-exemple.fr': { status: 200 } },
			registry: { 'galerie-exemple.fr': inOneYear }
		});
		const checks = byKind((await checkDomainHealth('galerie-exemple.fr', now)).checks);
		expect(checks.www).toMatchObject({ code: 'www_redirect', level: 'ok', params: { from: 'galerie-exemple.fr', to: 'www.galerie-exemple.fr' } });
	});

	it('nom www : la racine doit renvoyer vers lui, et le registre est interrogé sur la racine', async () => {
		const fetchMock = stubFetch({
			dns: { 'www.galerie-exemple.fr': { A: ['104.21.0.1'] }, 'galerie-exemple.fr': { A: ['104.21.0.1'] } },
			sites: { 'www.galerie-exemple.fr': { status: 200 }, 'galerie-exemple.fr': { status: 200 } },
			registry: { 'galerie-exemple.fr': inOneYear }
		});
		const checks = byKind((await checkDomainHealth('www.galerie-exemple.fr', now)).checks);
		expect(checks.www).toMatchObject({ code: 'www_duplicate', level: 'warning', params: { companion: 'galerie-exemple.fr' } });
		expect(checks.expiry).toMatchObject({ code: 'expiry_ok' });
		const rdapCalls = fetchMock.mock.calls.map(([input]) => String(input)).filter((url) => url.startsWith(RDAP_SERVER));
		expect(rdapCalls).toEqual([`${RDAP_SERVER}domain/galerie-exemple.fr`]);
	});

	it('domaine qui ne mène nulle part : erreurs claires, www manquant signalé', async () => {
		stubFetch({ dns: {}, sites: {}, registry: { 'galerie-exemple.fr': inOneYear } });
		const checks = byKind((await checkDomainHealth('galerie-exemple.fr', now)).checks);
		expect(checks.dns).toMatchObject({ code: 'dns_none', level: 'error' });
		expect(checks.https).toMatchObject({ code: 'https_down', level: 'error' });
		expect(checks.www).toMatchObject({ code: 'www_missing', level: 'warning', params: { companion: 'www.galerie-exemple.fr' } });
	});

	it("réponses en erreur, délai dépassé et www qui part ailleurs", async () => {
		stubFetch({
			dns: { 'galerie-exemple.fr': { A: ['104.21.0.1'] }, 'www.galerie-exemple.fr': { A: ['104.21.0.9'] } },
			sites: { 'galerie-exemple.fr': { status: 503 }, 'www.galerie-exemple.fr': { status: 200, finalHost: 'ancien-hebergeur.example' } },
			registry: { 'galerie-exemple.fr': inOneYear }
		});
		let checks = byKind((await checkDomainHealth('galerie-exemple.fr', now)).checks);
		expect(checks.https).toMatchObject({ code: 'https_status', level: 'error', params: { status: 503 } });
		expect(checks.www).toMatchObject({ code: 'www_elsewhere', level: 'warning', params: { target: 'ancien-hebergeur.example' } });

		stubFetch({
			dns: { 'galerie-exemple.fr': { A: ['104.21.0.1'] }, 'www.galerie-exemple.fr': { A: ['104.21.0.1'] } },
			sites: { 'galerie-exemple.fr': 'timeout', 'www.galerie-exemple.fr': { status: 404 } },
			registry: { 'galerie-exemple.fr': inOneYear }
		});
		checks = byKind((await checkDomainHealth('galerie-exemple.fr', now)).checks);
		expect(checks.https).toMatchObject({ code: 'https_timeout', level: 'error' });
		expect(checks.www).toMatchObject({ code: 'www_down', level: 'error' });
	});

	it("expiration proche, très proche ou dépassée, et date non publiée", async () => {
		const world = (expiresAt: string | null): World => ({
			dns: { 'galerie-exemple.fr': { A: ['104.21.0.1'] } },
			sites: { 'galerie-exemple.fr': { status: 200 } },
			registry: { 'galerie-exemple.fr': expiresAt }
		});
		stubFetch(world('2026-12-20T00:00:00Z'));
		expect(byKind((await checkDomainHealth('galerie-exemple.fr', now)).checks).expiry).toMatchObject({ code: 'expiry_soon', level: 'warning', params: { days: 15 } });
		stubFetch(world('2026-12-08T00:00:00Z'));
		expect(byKind((await checkDomainHealth('galerie-exemple.fr', now)).checks).expiry).toMatchObject({ code: 'expiry_soon', level: 'error' });
		stubFetch(world('2026-11-01T00:00:00Z'));
		expect(byKind((await checkDomainHealth('galerie-exemple.fr', now)).checks).expiry).toMatchObject({ code: 'expiry_past', level: 'error' });
		stubFetch(world(null));
		expect(byKind((await checkDomainHealth('galerie-exemple.fr', now)).checks).expiry).toMatchObject({ code: 'expiry_unknown', level: 'warning', params: { issue: null } });
	});

	it('sous-domaine sans www : pas de contrôle www, le registre trouve le domaine parent', async () => {
		stubFetch({
			dns: { 'boutique.galerie-exemple.fr': { CNAME: ['galerie.example.net'], A: ['104.21.0.1'] } },
			sites: { 'boutique.galerie-exemple.fr': { status: 200 } },
			registry: { 'galerie-exemple.fr': inOneYear }
		});
		const health = await checkDomainHealth('boutique.galerie-exemple.fr', now);
		expect(health.checks.map((check) => check.kind)).toEqual(['dns', 'https', 'expiry']);
		expect(byKind(health.checks).dns).toMatchObject({ code: 'dns_ok', params: { alias: 'galerie.example.net' } });
		expect(byKind(health.checks).expiry).toMatchObject({ code: 'expiry_ok' });
	});

	it("adresse fournie par Cloudflare : ni www ni registre", async () => {
		const fetchMock = stubFetch({
			dns: { 'galerie.compte-exemple.workers.dev': { A: ['104.21.0.1'] } },
			sites: { 'galerie.compte-exemple.workers.dev': { status: 200 } }
		});
		const health = await checkDomainHealth('galerie.compte-exemple.workers.dev', now);
		expect(health.checks.map((check) => check.code)).toEqual(['dns_ok', 'https_ok', 'expiry_platform']);
		expect(fetchMock.mock.calls.some(([input]) => String(input).includes('rdap') || String(input).includes('iana'))).toBe(false);
	});

	it("DNS public injoignable et extension sans registre : avertissements, jamais d'exception", async () => {
		stubFetch({ dnsStatus: 500, sites: { 'galerie-exemple.io': { status: 200 } }, extensions: ['com'] });
		const checks = byKind((await checkDomainHealth('galerie-exemple.io', now)).checks);
		expect(checks.dns).toMatchObject({ code: 'dns_unknown', level: 'warning' });
		expect(checks.www).toMatchObject({ code: 'www_unknown', level: 'warning' });
		expect(checks.expiry).toMatchObject({ code: 'expiry_unknown', level: 'warning', params: { issue: { code: 'no_rdap', params: { extension: 'io' } } } });
	});
});
