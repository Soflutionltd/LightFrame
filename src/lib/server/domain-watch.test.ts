import { describe, expect, it } from 'vitest';
import { companionRedirect, domainFindings, parseRdap, registrableCandidates } from './domain-watch';
import { findingText } from '#lib/security-findings.js';
import type { DomainState, SiteDomain } from '#lib/types/domains.js';

const now = new Date('2026-10-30T12:00:00Z');

function siteDomain(overrides: Partial<SiteDomain> = {}, state: Partial<DomainState> = {}): SiteDomain {
	return {
		siteId: 's1',
		hostname: 'galerie-exemple.fr',
		method: 'nameservers',
		phase: 'live',
		state: {
			hostname: 'galerie-exemple.fr',
			method: 'nameservers',
			phase: 'live',
			zone: { id: 'z', name: 'galerie-exemple.fr', status: 'active', nameServers: ['ada.ns.cloudflare.com', 'bob.ns.cloudflare.com'], originalNameServers: [] },
			targets: [],
			records: [],
			cname: null,
			replaced: [],
			...state
		},
		replaced: [],
		watch: {},
		lastError: null,
		liveAt: now.toISOString(),
		checkedAt: null,
		createdAt: now.toISOString(),
		...overrides
	};
}

const inDays = (days: number) => new Date(now.getTime() + days * 86_400_000).toISOString();

describe('domainFindings', () => {
	it('rien à signaler pour un domaine sain', () => {
		const watch = { nameServers: ['ada.ns.cloudflare.com', 'bob.ns.cloudflare.com'], mx: ['1 mx1.mail.ovh.net'], expiresAt: inDays(200), failures: 0 };
		expect(domainFindings(siteDomain(), watch, watch, now)).toEqual([]);
	});

	it('alerte à 30 jours puis en urgence à 7 jours de l’expiration', () => {
		const warning = domainFindings(siteDomain(), {}, { expiresAt: inDays(20), registrar: 'OVH' }, now);
		expect(warning).toEqual([expect.objectContaining({ key: 'domain-expiry:30', level: 'warning' })]);
		expect(findingText(warning[0]).detail).toContain('chez OVH');
		expect(findingText(warning[0], 'en').title).toBe('galerie-exemple.fr expires in 20 days');
		const critical = domainFindings(siteDomain(), {}, { expiresAt: inDays(3) }, now);
		expect(critical).toEqual([expect.objectContaining({ key: 'domain-expiry:7', level: 'critical' })]);
	});

	it('signale un changement de serveurs de noms, pas leur ordre', () => {
		const same = domainFindings(siteDomain(), {}, { nameServers: ['bob.ns.cloudflare.com', 'ada.ns.cloudflare.com'] }, now);
		expect(same).toEqual([]);
		const changed = domainFindings(siteDomain(), {}, { nameServers: ['dns1.ovh.net', 'ns1.ovh.net'] }, now);
		expect(changed).toEqual([expect.objectContaining({ key: 'domain-ns-changed', level: 'critical' })]);
	});

	it('signale un MX changé une seule fois, à la clé de la nouvelle valeur', () => {
		const findings = domainFindings(siteDomain(), { mx: ['1 mx1.mail.ovh.net'] }, { mx: ['10 mx.pirate.example'] }, now);
		expect(findings).toEqual([expect.objectContaining({ key: 'domain-mx-changed:10 mx.pirate.example', level: 'warning' })]);
		expect(domainFindings(siteDomain(), {}, { mx: ['1 mx1.mail.ovh.net'] }, now)).toEqual([]);
	});

	it('attend deux contrôles sans réponse avant de dire le site hors ligne', () => {
		const probe = { ok: false, status: null, ms: 10_000, error: 'timeout', at: now.toISOString() };
		expect(domainFindings(siteDomain(), {}, { probe, failures: 1 }, now)).toEqual([]);
		expect(domainFindings(siteDomain(), {}, { probe, failures: 2 }, now)).toEqual([
			expect.objectContaining({ key: 'domain-down', level: 'critical' })
		]);
	});

	it('ne vérifie pas les serveurs de noms d’un domaine en CNAME', () => {
		const domain = siteDomain({ method: 'cname', hostname: 'www.client.fr' }, { zone: null });
		expect(domainFindings(domain, {}, { nameServers: ['dns1.ovh.net'] }, now)).toEqual([]);
	});
});

describe('companionRedirect', () => {
	it('renvoie le www vers la racine choisie, et l’inverse', () => {
		expect(companionRedirect(new URL('https://www.galerie-exemple.fr/contact?x=1'), 'galerie-exemple.fr')).toBe('https://galerie-exemple.fr/contact?x=1');
		expect(companionRedirect(new URL('https://galerie-exemple.fr/'), 'www.galerie-exemple.fr')).toBe('https://www.galerie-exemple.fr/');
	});

	it('laisse le domaine choisi et l’adresse provisoire tranquilles', () => {
		expect(companionRedirect(new URL('https://galerie-exemple.fr/'), 'galerie-exemple.fr')).toBeNull();
		expect(companionRedirect(new URL('https://galerie-exemple.exemple.workers.dev/'), 'galerie-exemple.fr')).toBeNull();
		expect(companionRedirect(new URL('https://www.galerie-exemple.fr/'), null)).toBeNull();
	});
});

describe('registrableCandidates et parseRdap', () => {
	it('prend la zone Cloudflare, sinon les parents du sous-domaine', () => {
		expect(registrableCandidates(siteDomain())).toEqual(['galerie-exemple.fr']);
		const cname = siteDomain({ method: 'cname', hostname: 'www.client.co.uk' }, { zone: null });
		expect(registrableCandidates(cname)).toEqual(['client.co.uk', 'co.uk']);
	});

	it('lit la date d’expiration et le registraire', () => {
		expect(
			parseRdap({
				events: [
					{ eventAction: 'registration', eventDate: '2015-02-01T00:00:00Z' },
					{ eventAction: 'expiration', eventDate: '2027-02-01T00:00:00Z' }
				],
				entities: [{ roles: ['registrar'], vcardArray: ['vcard', [['version', {}, 'text', '4.0'], ['fn', {}, 'text', 'OVH']]] }]
			})
		).toEqual({ expiresAt: '2027-02-01T00:00:00Z', registrar: 'OVH' });
		expect(parseRdap({})).toEqual({ expiresAt: null, registrar: null });
	});
});
