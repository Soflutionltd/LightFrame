/**
 * LIGHTFRAME - Domaine d'une instance hors flotte : contrôles en direct, en lecture seule.
 *
 * Sans service central ni jeton Cloudflare, l'instance ne peut rien changer à son domaine : elle
 * regarde seulement, de l'extérieur, ce que verrait un visiteur (DNS public, HTTPS, www, date
 * d'expiration au registre). Chaque contrôle a son délai et capte ses erreurs : aucun ne fait
 * échouer la page, et seul le nom de domaine sort vers les services interrogés.
 */
import type { DomainHealth, DomainHealthCheck } from '#lib/types/domains.js';
import type { Site } from '#lib/types/site.js';
import { DomainIssueError, fetchRdap, publicRecords } from './domains';
import { parentDomains } from './domain-watch';
import { isPublicHost, siteOrigin } from './indexnow';

const DAY_MS = 86_400_000;
const DNS_TIMEOUT_MS = 3_000;
const HTTP_TIMEOUT_MS = 6_000;
const RDAP_TIMEOUT_MS = 6_000;
const EXPIRY_WARNING_DAYS = 30;
const EXPIRY_CRITICAL_DAYS = 7;
/** Adresses fournies par Cloudflare : pas de www à relier ni de nom à renouveler. */
const PLATFORM_SUFFIXES = ['.workers.dev', '.pages.dev'];
const USER_AGENT = 'LightFrame-Monitor/1.0';

/** D'où vient le nom affiché : l'adresse publique enregistrée pour le site, ou l'adresse de la requête. */
export type HostnameSource = 'site' | 'request';

/**
 * Nom de domaine public du site. Sur une instance d'un seul site, l'administration est servie par
 * le même Worker que le site : l'adresse de la requête est donc celle du site, sauf si une adresse
 * publique est enregistrée (balises canonical, plan du site), qui l'emporte. Une adresse locale
 * ou privée n'est pas un domaine : null.
 */
export function publicHostname(site: Pick<Site, 'custom_domain'>, requestUrl: URL): { hostname: string; source: HostnameSource } | null {
	const origin = siteOrigin(site, requestUrl.origin);
	if (origin !== requestUrl.origin && URL.canParse(origin)) {
		const hostname = new URL(origin).hostname;
		if (isPublicHost(hostname)) return { hostname, source: 'site' };
	}
	return isPublicHost(requestUrl.hostname) ? { hostname: requestUrl.hostname, source: 'request' } : null;
}

function isPlatformHost(hostname: string): boolean {
	return PLATFORM_SUFFIXES.some((suffix) => hostname.endsWith(suffix));
}

class TimeoutError extends Error {}

function within<T>(promise: Promise<T>, ms: number): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<never>((_, reject) => {
		timer = setTimeout(() => reject(new TimeoutError()), ms);
	});
	return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

type Lookup = { addresses: string[]; alias: string | null } | null;

/** A, AAAA et CNAME d'un nom ; null si aucune des trois questions n'a eu de réponse. */
async function lookup(hostname: string): Promise<Lookup> {
	const answers = await Promise.allSettled(
		(['A', 'AAAA', 'CNAME'] as const).map((type) => within(publicRecords(hostname, type), DNS_TIMEOUT_MS))
	);
	if (answers.every((answer) => answer.status === 'rejected')) return null;
	const records = answers.map((answer) => (answer.status === 'fulfilled' ? answer.value : []));
	return { addresses: [...records[0], ...records[1]], alias: records[2][0] ?? null };
}

type Visit = { status: number; finalHost: string; ms: number } | { failure: 'timeout' | 'network' };

/** Ouvre https://nom/ en suivant les redirections, sans lire la page. */
async function visit(hostname: string): Promise<Visit> {
	const started = Date.now();
	const url = `https://${hostname}/`;
	try {
		const response = await fetch(url, {
			redirect: 'follow',
			headers: { 'user-agent': USER_AGENT },
			signal: AbortSignal.timeout(HTTP_TIMEOUT_MS)
		});
		await response.body?.cancel();
		return { status: response.status, finalHost: new URL(response.url || url).hostname, ms: Date.now() - started };
	} catch (error) {
		const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
		return { failure: timedOut ? 'timeout' : 'network' };
	}
}

function dnsCheck(found: Lookup): DomainHealthCheck {
	if (!found) return { kind: 'dns', code: 'dns_unknown', level: 'warning', params: {} };
	if (!found.addresses.length) return { kind: 'dns', code: 'dns_none', level: 'error', params: {} };
	return { kind: 'dns', code: 'dns_ok', level: 'ok', params: found };
}

function httpsCheck(result: Visit): DomainHealthCheck {
	if ('failure' in result) {
		return result.failure === 'timeout'
			? { kind: 'https', code: 'https_timeout', level: 'error', params: {} }
			: { kind: 'https', code: 'https_down', level: 'error', params: {} };
	}
	if (result.status < 400) return { kind: 'https', code: 'https_ok', level: 'ok', params: { status: result.status, ms: result.ms } };
	return { kind: 'https', code: 'https_status', level: result.status >= 500 ? 'error' : 'warning', params: { status: result.status } };
}

/** L'autre adresse du domaine (avec ou sans www), et si son absence mérite d'être signalée. */
function companionOf(hostname: string): { companion: string; expected: boolean } {
	if (hostname.startsWith('www.')) return { companion: hostname.slice(4), expected: true };
	// Racine du domaine : un visiteur sur deux tape www. Sous-domaine : seulement si ce www existe.
	return { companion: `www.${hostname}`, expected: hostname.split('.').length <= 2 };
}

function wwwCheck(hostname: string, main: Visit, found: Lookup, other: Visit): DomainHealthCheck | null {
	const { companion, expected } = companionOf(hostname);
	if (!('failure' in main) && main.finalHost === companion) {
		return { kind: 'www', code: 'www_redirect', level: 'ok', params: { from: hostname, to: companion } };
	}
	if (!found) return expected ? { kind: 'www', code: 'www_unknown', level: 'warning', params: { companion } } : null;
	if (!found.addresses.length) return expected ? { kind: 'www', code: 'www_missing', level: 'warning', params: { companion } } : null;
	if ('failure' in other || other.status >= 400) return { kind: 'www', code: 'www_down', level: 'error', params: { companion } };
	if (other.finalHost === hostname) return { kind: 'www', code: 'www_redirect', level: 'ok', params: { from: companion, to: hostname } };
	if (other.finalHost === companion) return { kind: 'www', code: 'www_duplicate', level: 'warning', params: { companion } };
	return { kind: 'www', code: 'www_elsewhere', level: 'warning', params: { companion, target: other.finalHost } };
}

/** Le nom sans www, puis ses parents : le premier que le registre connaît est le domaine enregistré. */
function registryCandidates(hostname: string): string[] {
	const bare = hostname.replace(/^www\./, '');
	return [bare, ...parentDomains(bare).filter((name) => name !== bare)];
}

async function expiryCheck(hostname: string, now: Date): Promise<DomainHealthCheck> {
	if (isPlatformHost(hostname)) return { kind: 'expiry', code: 'expiry_platform', level: 'ok', params: {} };
	try {
		const { expiresAt, registrar } = await within(fetchRdap(registryCandidates(hostname)), RDAP_TIMEOUT_MS);
		if (!expiresAt) return { kind: 'expiry', code: 'expiry_unknown', level: 'warning', params: { issue: null } };
		const days = Math.floor((new Date(expiresAt).getTime() - now.getTime()) / DAY_MS);
		const params = { date: expiresAt, days, registrar };
		if (days < 0) return { kind: 'expiry', code: 'expiry_past', level: 'error', params };
		if (days <= EXPIRY_WARNING_DAYS) return { kind: 'expiry', code: 'expiry_soon', level: days <= EXPIRY_CRITICAL_DAYS ? 'error' : 'warning', params };
		return { kind: 'expiry', code: 'expiry_ok', level: 'ok', params };
	} catch (error) {
		return { kind: 'expiry', code: 'expiry_unknown', level: 'warning', params: { issue: error instanceof DomainIssueError ? error.issue : null } };
	}
}

/** Tous les contrôles en parallèle ; ne rejette jamais. */
export async function checkDomainHealth(hostname: string, now = new Date()): Promise<DomainHealth> {
	const platform = isPlatformHost(hostname);
	const { companion } = companionOf(hostname);
	const [found, main, companionFound, companionVisit, expiry] = await Promise.all([
		lookup(hostname),
		visit(hostname),
		platform ? null : lookup(companion),
		platform ? ({ failure: 'network' } as const) : visit(companion),
		expiryCheck(hostname, now)
	]);
	const www = platform ? null : wwwCheck(hostname, main, companionFound, companionVisit);
	const checks = [dnsCheck(found), httpsCheck(main), ...(www ? [www] : []), expiry];
	return { hostname, checkedAt: now.toISOString(), checks };
}
