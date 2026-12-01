/**
 * LIGHTFRAME - Sécurité : attaques arrêtées par Cloudflare avant d'atteindre le site.
 *
 * API GraphQL Analytics, jeu `firewallEventsAdaptive` (disponible en offre gratuite : 30 jours
 * au plus par requête, 31 jours d'historique). L'agrégation par groupes n'est pas ouverte en
 * offre gratuite : la liste est lue puis regroupée ici.
 * Jeton à droit unique « Zone Analytics : lecture », limité à la zone du site.
 */
import { m } from '#lib/paraglide/messages.js';
import type { FirewallEvent, FirewallReport } from '#lib/types/security.js';

const GRAPHQL_URL = 'https://api.cloudflare.com/client/v4/graphql';
export const FIREWALL_EVENT_LIMIT = 5000;

/** Anciennes adresses d'images d'un site WordPress migré, encore demandées par des robots. */
const LEGACY_PATHS = [/^\/wp-content\/uploads\//i];

const QUERY = `query FirewallEvents($zoneTag: string, $since: Time!, $until: Time!, $limit: uint64!) {
  viewer {
    zones(filter: { zoneTag: $zoneTag }) {
      firewallEventsAdaptive(filter: { datetime_geq: $since, datetime_leq: $until }, limit: $limit, orderBy: [datetime_DESC]) {
        datetime action source clientCountryName clientRequestPath clientRequestHTTPMethodName clientIP userAgent
      }
    }
  }
}`;

export class FirewallError extends Error {}

type RawEvent = {
	datetime: string;
	action: string;
	source: string;
	clientCountryName: string | null;
	clientRequestPath: string;
	clientRequestHTTPMethodName: string;
	clientIP: string | null;
	userAgent: string | null;
};

type GraphqlResponse = {
	data?: { viewer?: { zones?: Array<{ firewallEventsAdaptive?: RawEvent[] }> } } | null;
	errors?: Array<{ message: string }> | null;
};

export async function fetchFirewallEvents(input: {
	token: string;
	zoneId: string;
	since: Date;
	until: Date;
	fetcher?: typeof fetch;
}): Promise<{ events: FirewallEvent[]; truncated: boolean }> {
	const response = await (input.fetcher ?? fetch)(GRAPHQL_URL, {
		method: 'POST',
		headers: { authorization: `Bearer ${input.token}`, 'content-type': 'application/json' },
		body: JSON.stringify({
			query: QUERY,
			variables: {
				zoneTag: input.zoneId,
				since: input.since.toISOString(),
				until: input.until.toISOString(),
				limit: FIREWALL_EVENT_LIMIT
			}
		})
	});
	if (response.status === 401 || response.status === 403) {
		throw new FirewallError(m.sec_fw_token_refused());
	}
	if (!response.ok) throw new FirewallError(m.sec_fw_status({ status: response.status }));
	const payload = (await response.json()) as GraphqlResponse;
	if (payload.errors?.length) {
		console.error('[security] Cloudflare GraphQL', payload.errors[0].message);
		throw new FirewallError(m.sec_fw_query_refused());
	}
	const zone = payload.data?.viewer?.zones?.[0];
	if (!zone) throw new FirewallError(m.sec_fw_zone_not_found());
	const raw = zone.firewallEventsAdaptive ?? [];
	return {
		truncated: raw.length >= FIREWALL_EVENT_LIMIT,
		events: raw
			.filter((event) => !LEGACY_PATHS.some((pattern) => pattern.test(event.clientRequestPath)))
			.map((event) => ({
				datetime: event.datetime,
				action: event.action,
				source: event.source,
				country: event.clientCountryName || null,
				path: event.clientRequestPath,
				method: event.clientRequestHTTPMethodName,
				ip: event.clientIP || null,
				userAgent: event.userAgent || null
			}))
	};
}

function countBy(events: FirewallEvent[], key: (event: FirewallEvent) => string | null, top: number) {
	const counts = new Map<string, number>();
	for (const event of events) {
		const value = key(event);
		if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
	}
	return [...counts.entries()]
		.map(([name, count]) => ({ key: name, count }))
		.sort((a, b) => b.count - a.count)
		.slice(0, top);
}

export function summarizeFirewall(events: FirewallEvent[], truncated: boolean): FirewallReport {
	return {
		total: events.length,
		truncated,
		byAction: countBy(events, (event) => event.action, 10),
		bySource: countBy(events, (event) => event.source, 10),
		byCountry: countBy(events, (event) => event.country, 10),
		byPath: countBy(events, (event) => event.path.slice(0, 120), 10),
		recent: events.slice(0, 50)
	};
}
