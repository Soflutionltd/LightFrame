import { describe, expect, it, vi } from 'vitest';
import { FIREWALL_EVENT_LIMIT, FirewallError, fetchFirewallEvents, summarizeFirewall } from './cloudflare-firewall';

/** Forme réelle d'une réponse `firewallEventsAdaptive` (relevée sur une zone en offre gratuite). */
function event(path: string, overrides: Record<string, string> = {}) {
	return {
		datetime: '2026-10-30T15:34:21Z',
		action: 'block',
		source: 'firewallManaged',
		clientCountryName: 'KR',
		clientRequestPath: path,
		clientRequestHTTPMethodName: 'GET',
		clientIP: '203.0.113.9',
		userAgent: 'Mozilla/5.0',
		...overrides
	};
}

function graphqlFetcher(body: unknown, status = 200) {
	return vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
}

const range = { token: 'token', zoneId: 'zone', since: new Date('2026-10-23T00:00:00Z'), until: new Date('2026-10-30T00:00:00Z') };

describe('fetchFirewallEvents', () => {
	it('envoie la requête de la zone et écarte les anciennes images WordPress', async () => {
		const fetcher = graphqlFetcher({
			data: {
				viewer: {
					zones: [
						{
							firewallEventsAdaptive: [
								event('/xmlrpc.php'),
								event('/', { action: 'managed_challenge', source: 'botFight', clientCountryName: 'US' }),
								event('/wp-content/uploads/2021/05/tableau.jpg')
							]
						}
					]
				}
			},
			errors: null
		});
		const result = await fetchFirewallEvents({ ...range, fetcher });
		expect(result.truncated).toBe(false);
		expect(result.events.map((item) => item.path)).toEqual(['/xmlrpc.php', '/']);
		const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe('https://api.cloudflare.com/client/v4/graphql');
		expect((init.headers as Record<string, string>).authorization).toBe('Bearer token');
		const sent = JSON.parse(String(init.body)) as { variables: Record<string, unknown> };
		expect(sent.variables).toMatchObject({ zoneTag: 'zone', since: '2026-10-23T00:00:00.000Z', limit: FIREWALL_EVENT_LIMIT });
	});

	it('signale un jeton refusé, une erreur GraphQL et une zone absente', async () => {
		await expect(fetchFirewallEvents({ ...range, fetcher: graphqlFetcher({}, 403) })).rejects.toThrow(/Zone Analytics/);
		await expect(
			fetchFirewallEvents({ ...range, fetcher: graphqlFetcher({ data: null, errors: [{ message: 'quota' }] }) })
		).rejects.toThrow(FirewallError);
		await expect(
			fetchFirewallEvents({ ...range, fetcher: graphqlFetcher({ data: { viewer: { zones: [] } }, errors: null }) })
		).rejects.toThrow(/introuvable/);
	});
});

describe('summarizeFirewall', () => {
	it('regroupe par réponse, protection, pays et adresse visée', () => {
		const events = [
			{ datetime: 'a', action: 'block', source: 'firewallManaged', country: 'KR', path: '/xmlrpc.php', method: 'POST', ip: null, userAgent: null },
			{ datetime: 'b', action: 'block', source: 'firewallManaged', country: 'KR', path: '/xmlrpc.php', method: 'POST', ip: null, userAgent: null },
			{ datetime: 'c', action: 'managed_challenge', source: 'botFight', country: null, path: '/', method: 'GET', ip: null, userAgent: null }
		];
		const report = summarizeFirewall(events, true);
		expect(report.total).toBe(3);
		expect(report.truncated).toBe(true);
		expect(report.byAction).toEqual([
			{ key: 'block', count: 2 },
			{ key: 'managed_challenge', count: 1 }
		]);
		expect(report.byCountry).toEqual([{ key: 'KR', count: 2 }]);
		expect(report.byPath[0]).toEqual({ key: '/xmlrpc.php', count: 2 });
		expect(report.recent).toHaveLength(3);
	});
});
