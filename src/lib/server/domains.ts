/**
 * LIGHTFRAME - Domaine du site : connexion et surveillance.
 *
 * Le site n'a aucun droit sur Cloudflare : chaque opération passe par le service central
 * (lightframe-updater, liaison UPDATER), qui vérifie que le domaine est attribué à ce site.
 * Ce module garde l'état dans `site_domains` et, une fois le domaine en ligne, le surveille à
 * chaque contrôle horaire : disponibilité, serveurs de noms, MX et date d'expiration.
 */
import { env } from 'cloudflare:workers';
import type { D1Like } from '#lib/db/d1-adapter.js';
import { domainIssueText, parseDomainIssues } from '#lib/domain-issues.js';
import { m } from '#lib/paraglide/messages.js';
import { isSiteInstance } from '#lib/server/site-loader.js';
import { callUpdater, instanceSlug } from '#lib/server/updates.js';
import { detectProvider } from '#lib/domain-providers.js';
import { zoneApex } from './domain-dns';
import type { DnsRecord, DomainCapabilities, DomainDns, DomainIssue, DomainMethod, DomainState, DomainWatch, RootMode, SiteDomain } from '#lib/types/domains.js';
import type { ScanFinding } from '#lib/types/security.js';
import { domainFindings, parseRdap, registrableCandidates } from './domain-watch';

const DAY_MS = 86_400_000;
const CANONICAL_TTL_MS = 5 * 60_000;

/** Domaine en ligne servi par cette instance, relu au plus toutes les 5 minutes par isolat. */
let canonicalCache: { hostname: string | null; at: number } | null = null;

/** Erreur du contrôle dont le code est enregistré ; le message suit la langue de la requête. */
export class DomainIssueError extends Error {
	constructor(readonly issue: DomainIssue) {
		super(domainIssueText(issue));
	}
}

function issueOf(error: unknown): DomainIssue {
	if (error instanceof DomainIssueError) return error.issue;
	return { code: 'text', params: { text: error instanceof Error ? error.message : String(error) } };
}

/** Connexion possible : instance d'un seul site, membre de la flotte, reliée au service central. */
export function domainsAvailable(): boolean {
	return isSiteInstance() && instanceSlug() !== null && Boolean(env.UPDATER);
}

function requireSlug(): string {
	const slug = instanceSlug();
	if (!slug) throw new Error(m.domain_err_not_fleet());
	return slug;
}

function updaterPost<T>(action: string, body: Record<string, unknown>): Promise<T> {
	return callUpdater<T>(`/domains/${action}`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ site: requireSlug(), ...body })
	});
}

export function fetchDomainCapabilities(): Promise<DomainCapabilities> {
	return callUpdater<DomainCapabilities>('/domains/capabilities');
}

type DomainRow = {
	site_id: string;
	hostname: string;
	method: DomainMethod;
	phase: SiteDomain['phase'];
	state: string;
	replaced_records: string;
	watch: string;
	last_error: string | null;
	live_at: string | null;
	checked_at: string | null;
	created_at: string;
};

function fromRow(row: DomainRow): SiteDomain {
	return {
		siteId: row.site_id,
		hostname: row.hostname,
		method: row.method,
		phase: row.phase,
		state: JSON.parse(row.state) as DomainState,
		replaced: JSON.parse(row.replaced_records) as DnsRecord[],
		watch: JSON.parse(row.watch) as DomainWatch,
		lastError: parseDomainIssues(row.last_error),
		liveAt: row.live_at,
		checkedAt: row.checked_at,
		createdAt: row.created_at
	};
}

export async function getSiteDomain(db: D1Like, siteId: string): Promise<SiteDomain | null> {
	const row = await db.prepare('SELECT * FROM site_domains WHERE site_id = ?').bind(siteId).first<DomainRow>();
	return row ? fromRow(row) : null;
}

async function store(db: D1Like, siteId: string, state: DomainState, now: Date, replaced?: DnsRecord[]): Promise<SiteDomain> {
	const existing = await getSiteDomain(db, siteId);
	const at = now.toISOString();
	const liveAt = state.phase === 'live' ? (existing?.liveAt ?? at) : null;
	await db
		.prepare(
			`INSERT INTO site_domains (site_id, hostname, method, phase, state, replaced_records, watch, last_error, live_at, checked_at, created_at, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, '{}', NULL, ?, ?, ?, ?)
			 ON CONFLICT(site_id) DO UPDATE SET hostname = excluded.hostname, method = excluded.method, phase = excluded.phase,
			   state = excluded.state, replaced_records = excluded.replaced_records, last_error = NULL, live_at = excluded.live_at,
			   checked_at = excluded.checked_at, updated_at = excluded.updated_at`
		)
		.bind(siteId, state.hostname, state.method, state.phase, JSON.stringify(state), JSON.stringify(replaced ?? existing?.replaced ?? []), liveAt, at, at, at)
		.run();
	canonicalCache = null;
	if (state.phase === 'live') {
		// Adresse canonique du site (balises canonical, plan du site, IndexNow) : le domaine relié.
		await db
			.prepare('UPDATE sites SET custom_domain = ?, updated_at = ? WHERE id = ? AND (custom_domain IS NULL OR custom_domain <> ?)')
			.bind(`https://${state.hostname}`, at, siteId, `https://${state.hostname}`)
			.run();
	}
	const saved = await getSiteDomain(db, siteId);
	if (!saved) throw new Error(m.domain_err_not_saved());
	return saved;
}

async function requireDomain(db: D1Like, siteId: string): Promise<SiteDomain> {
	const domain = await getSiteDomain(db, siteId);
	if (!domain) throw new Error(m.domain_err_none());
	return domain;
}

/** Nom saisi (avec ou sans https://, chemin ou point final) en forme ASCII ; le service central le revalide. */
function asciiHostname(input: string): string {
	const raw = input.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/?#].*$/, '').replace(/\.$/, '');
	try {
		return new URL(`https://${raw}`).hostname;
	} catch {
		throw new Error(m.domain_err_invalid({ host: input.trim() }));
	}
}

/** Méthode CNAME : racine, prestataire reconnu, et sort de la racine selon ce qu'il sait faire. */
async function cnameDns(hostname: string): Promise<{ dns: DomainDns; root: RootMode }> {
	const { apex, nameServers } = await zoneApex(hostname);
	const provider = detectProvider(nameServers);
	return { dns: { apex, nameServers, provider: provider?.id ?? null }, root: provider?.aliasAtRoot ? 'alias' : 'redirect' };
}

export async function connectDomain(db: D1Like, siteId: string, hostname: string, method: DomainMethod, now = new Date()): Promise<SiteDomain> {
	const existing = await getSiteDomain(db, siteId);
	if (existing) throw new Error(m.domain_err_already({ host: existing.hostname }));
	if (method === 'cname') {
		const { dns, root } = await cnameDns(asciiHostname(hostname));
		const state = await updaterPost<DomainState>('connect', { hostname, method, apex: dns.apex, root });
		return store(db, siteId, { ...state, dns }, now);
	}
	const state = await updaterPost<DomainState>('connect', { hostname, method });
	return store(db, siteId, state, now);
}

export async function refreshDomain(db: D1Like, siteId: string, recheck: boolean, now = new Date()): Promise<SiteDomain> {
	const domain = await requireDomain(db, siteId);
	if (domain.method === 'cname') {
		// Relu à chaque fois : le client peut avoir ajouté un ALIAS ou changé de prestataire.
		const { dns, root } = await cnameDns(domain.hostname);
		const state = await updaterPost<DomainState>('refresh', { hostname: domain.hostname, method: domain.method, apex: dns.apex, root });
		return store(db, siteId, { ...state, dns }, now);
	}
	const state = await updaterPost<DomainState>('refresh', { hostname: domain.hostname, method: domain.method, recheck });
	return store(db, siteId, state, now);
}

export async function importZoneFile(db: D1Like, siteId: string, bind: string, now = new Date()): Promise<SiteDomain> {
	const domain = await requireDomain(db, siteId);
	const state = await updaterPost<DomainState>('import', { hostname: domain.hostname, bind });
	return store(db, siteId, state, now);
}

/** Met le site en ligne sur le domaine ; les enregistrements de l'ancien site sont gardés pour la déconnexion. */
export async function switchDomain(db: D1Like, siteId: string, now = new Date()): Promise<SiteDomain> {
	const domain = await requireDomain(db, siteId);
	const state = await updaterPost<DomainState>('switch', { hostname: domain.hostname });
	return store(db, siteId, state, now, [...domain.replaced, ...state.replaced]);
}

export async function disconnectDomain(db: D1Like, siteId: string): Promise<void> {
	const domain = await requireDomain(db, siteId);
	await updaterPost('disconnect', {
		hostname: domain.hostname,
		method: domain.method,
		restore: domain.replaced,
		apex: domain.state.dns?.apex ?? null
	});
	await db.prepare('DELETE FROM site_domains WHERE site_id = ?').bind(siteId).run();
	canonicalCache = null;
	await db
		.prepare('UPDATE sites SET custom_domain = NULL, updated_at = ? WHERE id = ? AND custom_domain = ?')
		.bind(new Date().toISOString(), siteId, `https://${domain.hostname}`)
		.run();
}

/**
 * Écrit les enregistrements d'envoi d'e-mails (Resend) dans la zone du site, quand ce site de la
 * flotte a relié son domaine par serveurs de noms. Rend false quand le site n'a pas la main sur ses
 * DNS (domaine relié par CNAME, ou instance hors flotte) : ils s'écrivent alors chez Resend.
 */
export async function writeMailRecords(
	db: D1Like,
	siteId: string,
	domainName: string,
	records: Array<{ name: string; type: string; value: string; priority?: number }>
): Promise<boolean> {
	if (!domainsAvailable()) return false;
	const domain = await getSiteDomain(db, siteId);
	if (!domain || domain.method !== 'nameservers' || !domain.state.zone || domain.state.zone.name !== domainName) return false;
	await updaterPost('mailrecords', { hostname: domain.hostname, records });
	return true;
}

/** Numéros des types d'enregistrement dans les réponses DNS sur HTTPS. */
const RECORD_TYPES = { A: 1, NS: 2, CNAME: 5, MX: 15, AAAA: 28 } as const;

/** Enregistrements publics d'un nom, lus par DNS sur HTTPS (sans dépendre de la zone Cloudflare). */
export async function publicRecords(name: string, type: keyof typeof RECORD_TYPES): Promise<string[]> {
	const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${type}`, {
		headers: { accept: 'application/dns-json' }
	});
	if (!res.ok) throw new DomainIssueError({ code: 'dns_status', params: { status: res.status, name } });
	const body = (await res.json()) as { Answer?: Array<{ type: number; data: string }> };
	const code = RECORD_TYPES[type];
	return (body.Answer ?? [])
		.filter((answer) => answer.type === code)
		.map((answer) => answer.data.toLowerCase().replace(/\.$/, ''))
		.sort();
}

/** Annuaire officiel de l'IANA : serveur RDAP du registre de chaque extension, relu chaque semaine. */
let rdapDirectory: { servers: Map<string, string>; at: number } | null = null;

async function rdapServer(extension: string): Promise<string | null> {
	if (!rdapDirectory || Date.now() - rdapDirectory.at > 7 * DAY_MS) {
		const res = await fetch('https://data.iana.org/rdap/dns.json');
		if (!res.ok) throw new DomainIssueError({ code: 'iana_unreachable', params: { status: res.status } });
		const { services } = (await res.json()) as { services: Array<[string[], string[]]> };
		const servers = new Map<string, string>();
		for (const [extensions, urls] of services) {
			const url = urls.find((item) => item.startsWith('https://')) ?? urls[0];
			for (const item of extensions) servers.set(item.toLowerCase(), url.endsWith('/') ? url : `${url}/`);
		}
		rdapDirectory = { servers, at: Date.now() };
	}
	return rdapDirectory.servers.get(extension) ?? null;
}

export async function fetchRdap(candidates: string[]): Promise<{ expiresAt: string | null; registrar: string | null }> {
	const extension = candidates[0].split('.').at(-1) ?? '';
	const server = await rdapServer(extension);
	if (!server) throw new DomainIssueError({ code: 'no_rdap', params: { extension } });
	for (const name of candidates) {
		const res = await fetch(`${server}domain/${encodeURIComponent(name)}`, {
			headers: { accept: 'application/rdap+json', 'user-agent': 'LightFrame-Monitor/1.0' }
		});
		if (res.status === 404) continue;
		if (!res.ok) throw new DomainIssueError({ code: 'rdap_status', params: { extension, status: res.status, name } });
		return parseRdap(await res.json());
	}
	throw new DomainIssueError({ code: 'rdap_not_found', params: { extension } });
}

/**
 * Contrôle horaire d'un domaine : avance la connexion tant qu'elle attend, puis surveille.
 * Chaque erreur est gardée dans `last_error` et affichée dans l'onglet Domaine.
 */
export async function watchDomain(db: D1Like, siteId: string, now = new Date()): Promise<ScanFinding[]> {
	let domain = await getSiteDomain(db, siteId);
	if (!domain) return [];
	const errors: DomainIssue[] = [];
	const note = (error: unknown) => errors.push(issueOf(error));
	const storedErrors = () => (errors.length ? JSON.stringify(errors) : null);

	if (domain.phase !== 'live') {
		try {
			domain = await refreshDomain(db, siteId, true, now);
		} catch (error) {
			note(error);
		}
		if (domain.phase !== 'live') {
			await db
				.prepare('UPDATE site_domains SET last_error = ?, checked_at = ? WHERE site_id = ?')
				.bind(storedErrors(), now.toISOString(), siteId)
				.run();
			return [];
		}
	}

	const before = domain.watch;
	const after: DomainWatch = { ...before };
	try {
		const probe = await updaterPost<{ ok: boolean; status: number | null; ms: number; error: string | null }>('probe', {
			hostname: domain.hostname,
			method: domain.method
		});
		after.probe = { ...probe, at: now.toISOString() };
		after.failures = probe.ok ? 0 : (before.failures ?? 0) + 1;
	} catch (error) {
		note(error);
	}
	const registrable = registrableCandidates(domain);
	try {
		if (domain.method === 'nameservers') after.nameServers = await publicRecords(registrable[0], 'NS');
		after.mx = await publicRecords(registrable[0], 'MX');
	} catch (error) {
		note(error);
	}
	if (!before.rdapCheckedAt || now.getTime() - new Date(before.rdapCheckedAt).getTime() >= DAY_MS) {
		try {
			Object.assign(after, await fetchRdap(registrable), { rdapError: null });
		} catch (error) {
			after.rdapError = issueOf(error);
		}
		after.rdapCheckedAt = now.toISOString();
	}

	await db
		.prepare('UPDATE site_domains SET watch = ?, last_error = ?, checked_at = ? WHERE site_id = ?')
		.bind(JSON.stringify(after), storedErrors(), now.toISOString(), siteId)
		.run();
	return domainFindings(domain, before, after, now);
}

/** Nom en ligne, ou null : sert à rediriger le www vers la racine (ou l'inverse). */
export async function liveHostname(db: D1Like | null): Promise<string | null> {
	if (canonicalCache && Date.now() - canonicalCache.at < CANONICAL_TTL_MS) return canonicalCache.hostname;
	if (!db) return null;
	let hostname: string | null = null;
	try {
		const row = await db.prepare("SELECT hostname FROM site_domains WHERE phase = 'live' LIMIT 1").first<{ hostname: string }>();
		hostname = row?.hostname ?? null;
	} catch (error) {
		// Simple redirection www : une base en retard de migration ne doit pas couper tout le site.
		console.error('[domains] domaine en ligne illisible', error);
	}
	canonicalCache = { hostname, at: Date.now() };
	return canonicalCache.hostname;
}
