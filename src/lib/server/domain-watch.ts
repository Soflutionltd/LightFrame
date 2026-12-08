/**
 * LIGHTFRAME - Domaine du site : règles de la surveillance, sans accès réseau ni base.
 */
import type { DomainWatch, SiteDomain } from '#lib/types/domains.js';
import type { ScanFinding } from '#lib/types/security.js';

const DAY_MS = 86_400_000;
const EXPIRY_WARNING_DAYS = 30;
const EXPIRY_CRITICAL_DAYS = 7;
/** Deux contrôles horaires d'affilée sans réponse avant d'alerter : une coupure d'une minute ne réveille personne. */
const DOWN_AFTER_FAILURES = 2;

/** Domaine enregistré chez le registraire : la zone Cloudflare, ou les parents possibles d'un sous-domaine. */
export function registrableCandidates(domain: SiteDomain): string[] {
	if (domain.state.zone) return [domain.state.zone.name];
	if (domain.state.dns) return [domain.state.dns.apex];
	return parentDomains(domain.hostname);
}

/** Le nom lui-même s'il n'a que deux niveaux, sinon ses parents, du plus long au plus court (sans l'extension). */
export function parentDomains(hostname: string): string[] {
	const labels = hostname.split('.');
	if (labels.length <= 2) return [hostname];
	const candidates: string[] = [];
	for (let start = 1; start <= labels.length - 2; start += 1) candidates.push(labels.slice(start).join('.'));
	return candidates;
}

export function parseRdap(body: unknown): { expiresAt: string | null; registrar: string | null } {
	const data = body as {
		events?: Array<{ eventAction?: string; eventDate?: string }>;
		entities?: Array<{ roles?: string[]; vcardArray?: [string, Array<[string, unknown, string, unknown]>] }>;
	};
	const expiresAt = data.events?.find((event) => event.eventAction === 'expiration')?.eventDate ?? null;
	const registrarEntity = data.entities?.find((entity) => entity.roles?.includes('registrar'));
	const name = registrarEntity?.vcardArray?.[1]?.find((field) => field[0] === 'fn')?.[3];
	return { expiresAt, registrar: typeof name === 'string' ? name : null };
}

/** Constats de la surveillance, à partir du relevé précédent et du relevé du jour. */
export function domainFindings(domain: SiteDomain, before: DomainWatch, after: DomainWatch, now: Date): ScanFinding[] {
	const findings: ScanFinding[] = [];
	if ((after.failures ?? 0) >= DOWN_AFTER_FAILURES) {
		findings.push({
			key: 'domain-down',
			level: 'critical',
			code: 'domain_down',
			params: { host: domain.hostname, count: after.failures ?? 0, error: after.probe?.error ?? null, status: after.probe?.status ?? null }
		});
	}
	const expected = domain.state.zone?.nameServers ?? [];
	if (domain.method === 'nameservers' && expected.length && after.nameServers?.length && !expected.every((server) => after.nameServers?.includes(server))) {
		findings.push({
			key: 'domain-ns-changed',
			level: 'critical',
			code: 'domain_ns_changed',
			params: { host: domain.hostname, found: after.nameServers, expected }
		});
	}
	if (before.mx && after.mx && before.mx.join(',') !== after.mx.join(',')) {
		findings.push({
			key: `domain-mx-changed:${after.mx.join(',')}`,
			level: 'warning',
			code: 'domain_mx_changed',
			params: { before: before.mx, after: after.mx }
		});
	}
	if (after.expiresAt) {
		const days = Math.floor((new Date(after.expiresAt).getTime() - now.getTime()) / DAY_MS);
		if (days <= EXPIRY_WARNING_DAYS) {
			const critical = days <= EXPIRY_CRITICAL_DAYS;
			findings.push({
				key: `domain-expiry:${critical ? EXPIRY_CRITICAL_DAYS : EXPIRY_WARNING_DAYS}`,
				level: critical ? 'critical' : 'warning',
				code: 'domain_expiry',
				params: { host: domain.hostname, days, registrar: after.registrar ?? null }
			});
		}
	}
	return findings;
}

/** www vers la racine (ou l'inverse) selon le nom choisi ; les autres adresses ne bougent pas. */
export function companionRedirect(url: URL, canonical: string | null): string | null {
	if (!canonical) return null;
	const companion = canonical.startsWith('www.') ? canonical.slice(4) : `www.${canonical}`;
	if (url.hostname !== companion) return null;
	return `https://${canonical}${url.pathname}${url.search}`;
}
