/**
 * LIGHTFRAME - Domaine du site : état renvoyé par le service central (même forme que
 * `DomainState` de updater/src/domains.ts) et relevé de la surveillance.
 */

export type DomainMethod = 'nameservers' | 'cname';
export type DomainPhase = 'awaiting_nameservers' | 'ready_to_switch' | 'live' | 'awaiting_cname';
/** Racine d'un domaine relié par CNAME : reliée par ALIAS, ou redirigée vers www chez le prestataire. */
export type RootMode = 'alias' | 'redirect';

export interface DnsRecord {
	id?: string;
	type: string;
	name: string;
	content: string;
	proxied?: boolean;
	ttl?: number;
	priority?: number;
}

export interface DomainState {
	hostname: string;
	method: DomainMethod;
	phase: DomainPhase;
	zone: { id: string; name: string; status: string; nameServers: string[]; originalNameServers: string[] } | null;
	targets: Array<{ hostname: string; attached: boolean; conflicts: DnsRecord[] }>;
	records: DnsRecord[];
	cname: {
		target: string;
		status: string;
		sslStatus: string;
		verification: Array<{ type: string; name: string; value: string }>;
		/** Racine du domaine quand le nom relié est son www ; null pour un autre sous-domaine. */
		root: { hostname: string; mode: RootMode; status: string | null; sslStatus: string | null } | null;
	} | null;
	replaced: DnsRecord[];
	/** Ajouté par le site (méthode CNAME) : racine du domaine, serveurs de noms publics et prestataire reconnu. */
	dns?: DomainDns;
}

export interface DomainDns {
	apex: string;
	nameServers: string[];
	/** Identifiant d'un prestataire de `domain-providers.ts`, ou null s'il n'est pas reconnu. */
	provider: string | null;
}

export interface DomainCapabilities {
	nameservers: boolean;
	cname: boolean;
	cnameTarget: string | null;
}

/** Erreur du contrôle horaire, enregistrée en code pour être lue dans la langue de l'administrateur. */
export type DomainIssue =
	| { code: 'dns_status'; params: { status: number; name: string } }
	| { code: 'iana_unreachable'; params: { status: number } }
	| { code: 'no_rdap'; params: { extension: string } }
	| { code: 'rdap_status'; params: { extension: string; status: number; name: string } }
	| { code: 'rdap_not_found'; params: { extension: string } }
	| { code: 'text'; params: { text: string } };

export interface DomainWatch {
	/** Date d'expiration chez le registraire (RDAP), relue une fois par jour. */
	expiresAt?: string | null;
	registrar?: string | null;
	rdapCheckedAt?: string;
	/** Raison pour laquelle la date d'expiration n'a pas pu être lue. */
	rdapError?: DomainIssue | string | null;
	/** Serveurs de noms et MX vus dans le DNS public au dernier contrôle. */
	nameServers?: string[];
	mx?: string[];
	probe?: { ok: boolean; status: number | null; ms: number; error: string | null; at: string };
	/** Contrôles d'affilée où le site n'a pas répondu. */
	failures?: number;
}

export interface SiteDomain {
	siteId: string;
	hostname: string;
	method: DomainMethod;
	phase: DomainPhase;
	state: DomainState;
	replaced: DnsRecord[];
	watch: DomainWatch;
	/** Codes du dernier contrôle, ou texte enregistré avant le passage aux codes. */
	lastError: DomainIssue[] | string | null;
	liveAt: string | null;
	checkedAt: string | null;
	createdAt: string;
}

/** Contrôles en direct d'une instance hors flotte (domain-health.ts). */
export type HealthLevel = 'ok' | 'warning' | 'error';

type Check<Kind extends string, Code extends string, Params = Record<string, never>> = {
	kind: Kind;
	code: Code;
	level: HealthLevel;
	params: Params;
};

type Expiry = { date: string; days: number; registrar: string | null };

export type DomainHealthCheck =
	| Check<'dns', 'dns_ok', { addresses: string[]; alias: string | null }>
	| Check<'dns', 'dns_none'>
	| Check<'dns', 'dns_unknown'>
	| Check<'https', 'https_ok', { status: number; ms: number }>
	| Check<'https', 'https_status', { status: number }>
	| Check<'https', 'https_timeout'>
	| Check<'https', 'https_down'>
	| Check<'www', 'www_redirect', { from: string; to: string }>
	| Check<'www', 'www_missing', { companion: string }>
	| Check<'www', 'www_duplicate', { companion: string }>
	| Check<'www', 'www_elsewhere', { companion: string; target: string }>
	| Check<'www', 'www_down', { companion: string }>
	| Check<'www', 'www_unknown', { companion: string }>
	| Check<'expiry', 'expiry_ok', Expiry>
	| Check<'expiry', 'expiry_soon', Expiry>
	| Check<'expiry', 'expiry_past', Expiry>
	| Check<'expiry', 'expiry_unknown', { issue: DomainIssue | null }>
	| Check<'expiry', 'expiry_platform'>;

export interface DomainHealth {
	hostname: string;
	checkedAt: string;
	checks: DomainHealthCheck[];
}
