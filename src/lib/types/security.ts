/**
 * LIGHTFRAME - Sécurité : journal, sondes des robots, contrôles automatiques, attaques bloquées.
 */
import { m } from '#lib/paraglide/messages.js';

export type SecuritySeverity = 'info' | 'warning' | 'critical';

export const SECURITY_EVENTS = {
	login_success: { label: m.sec_ev_login_success, severity: 'info', group: 'login' },
	login_2fa_pending: { label: m.sec_ev_login_2fa_pending, severity: 'info', group: 'login' },
	login_failed: { label: m.sec_ev_login_failed, severity: 'warning', group: 'login' },
	login_locked: { label: () => m.sec_ev_login_locked({ minutes: 15, failures: 10 }), severity: 'critical', group: 'login' },
	rate_limited: { label: m.sec_ev_rate_limited, severity: 'warning', group: 'login' },
	twofa_failed: { label: m.sec_ev_twofa_failed, severity: 'warning', group: 'login' },
	twofa_enabled: { label: m.sec_ev_twofa_enabled, severity: 'info', group: 'account' },
	twofa_disabled: { label: m.sec_ev_twofa_disabled, severity: 'critical', group: 'account' },
	twofa_required: { label: m.sec_ev_twofa_required, severity: 'warning', group: 'access' },
	password_changed: { label: m.sec_ev_password_changed, severity: 'warning', group: 'account' },
	password_reset: { label: m.sec_ev_password_reset, severity: 'warning', group: 'account' },
	password_reset_link: { label: m.sec_ev_password_reset_link, severity: 'warning', group: 'account' },
	email_changed: { label: m.sec_ev_email_changed, severity: 'critical', group: 'account' },
	account_created: { label: m.sec_ev_account_created, severity: 'warning', group: 'account' },
	sessions_revoked: { label: m.sec_ev_sessions_revoked, severity: 'info', group: 'account' },
	api_key_created: { label: m.sec_ev_api_key_created, severity: 'warning', group: 'account' },
	api_key_revoked: { label: m.sec_ev_api_key_revoked, severity: 'info', group: 'account' },
	domain_changed: { label: m.sec_ev_domain_changed, severity: 'warning', group: 'account' },
	assistant_published: { label: m.sec_ev_assistant_published, severity: 'info', group: 'access' },
	assistant_published_free: { label: m.sec_ev_assistant_published_free, severity: 'warning', group: 'access' },
	assistant_deleted: { label: m.sec_ev_assistant_deleted, severity: 'warning', group: 'access' },
	assistant_autonomy_changed: { label: m.sec_ev_assistant_autonomy_changed, severity: 'warning', group: 'account' },
	assistant_site_granted: { label: m.sec_ev_assistant_site_granted, severity: 'warning', group: 'account' },
	assistant_site_revoked: { label: m.sec_ev_assistant_site_revoked, severity: 'info', group: 'account' },
	preview_links_revoked: { label: m.sec_ev_preview_links_revoked, severity: 'info', group: 'account' },
	site_ownership_transferred: { label: m.sec_ev_site_ownership_transferred, severity: 'critical', group: 'account' },
	super_admin_transfer_requested: { label: m.sec_ev_super_admin_transfer_requested, severity: 'critical', group: 'account' },
	super_admin_transfer_cancelled: { label: m.sec_ev_super_admin_transfer_cancelled, severity: 'warning', group: 'account' },
	upload_refused: { label: m.sec_ev_upload_refused, severity: 'warning', group: 'files' },
	access_denied: { label: m.sec_ev_access_denied, severity: 'warning', group: 'access' },
	alert_sent: { label: m.sec_ev_alert_sent, severity: 'info', group: 'alerts' }
} as const satisfies Record<string, { label: () => string; severity: SecuritySeverity; group: SecurityEventGroup }>;

export type SecurityEventGroup = 'login' | 'account' | 'access' | 'files' | 'alerts';

export type SecurityEventKind = keyof typeof SECURITY_EVENTS;

export type SecurityEvent = {
	id: string;
	kind: SecurityEventKind;
	severity: SecuritySeverity;
	email: string | null;
	ip: string | null;
	country: string | null;
	userAgent: string | null;
	path: string | null;
	detail: Record<string, unknown>;
	createdAt: string;
};

export type ProbeCategory = 'wordpress' | 'php' | 'secrets' | 'scanner';

export const PROBE_LABELS: Record<ProbeCategory, () => string> = {
	wordpress: m.sec_probe_wordpress,
	php: m.sec_probe_php,
	secrets: m.sec_probe_secrets,
	scanner: m.sec_probe_scanner
};

export type ProbeSummary = {
	total: number;
	byCategory: Array<{ category: ProbeCategory; hits: number }>;
	topPaths: Array<{ path: string; category: ProbeCategory; hits: number; lastSeen: string; lastCountry: string | null }>;
};

export type FindingLevel = 'critical' | 'warning' | 'info';

export type FindingContentKind = 'page' | 'post' | 'artwork' | 'menu' | 'collection_item';
export type SuspiciousCodeKind = 'script' | 'javascript_url' | 'event_handler' | 'embed' | 'iframe';

/** Ce que dit un constat : un code et ses valeurs, mis en phrase dans la langue de qui le lit. */
export type FindingData =
	| { code: 'content_code'; params: { kind: FindingContentKind; name: string; pattern: SuspiciousCodeKind } }
	| { code: 'members_without_2fa'; params: { count: number; emails: string[] } }
	| { code: 'new_member'; params: { email: string; role: string } }
	| { code: 'new_api_key'; params: { name: string; email: string } }
	| { code: 'stale_api_key'; params: { name: string; days: number } }
	| { code: 'forbidden_media'; params: { name: string; type: string } }
	| { code: 'login_spike'; params: { count: number; countries: string[] } }
	| { code: 'uploads_refused'; params: { count: number } }
	| { code: 'twofa_disabled' | 'email_changed'; params: { email: string | null; country: string | null } }
	| { code: 'new_country'; params: { email: string; country: string } }
	| { code: 'domain_down'; params: { host: string; count: number; error: string | null; status: number | null } }
	| { code: 'domain_ns_changed'; params: { host: string; found: string[]; expected: string[] } }
	| { code: 'domain_mx_changed'; params: { before: string[]; after: string[] } }
	| { code: 'domain_expiry'; params: { host: string; days: number; registrar: string | null } }
	| { code: 'resend_revoked'; params: Record<string, never> };

/** Constat enregistré avant la traduction de l'administration : texte français figé. */
type LegacyFinding = { code?: undefined; title: string; detail: string };

export type ScanFinding = {
	/** Identifiant stable d'un constat : une alerte n'est envoyée qu'une fois par jour et par constat. */
	key: string;
	level: FindingLevel;
} & (FindingData | LegacyFinding);

export type SecurityScan = {
	id: string;
	source: 'schedule' | 'manual';
	findings: ScanFinding[];
	createdAt: string;
};

export type ProtectionCheck = {
	id: string;
	label: string;
	status: 'ok' | 'warning' | 'critical';
	detail: string;
};

/** Réponses du pare-feu Cloudflare (champ `action`). */
export const FIREWALL_ACTIONS: Record<string, () => string> = {
	block: m.sec_fw_action_block,
	managed_challenge: m.sec_fw_action_managed_challenge,
	challenge: m.sec_fw_action_challenge,
	jschallenge: m.sec_fw_action_js_challenge,
	js_challenge: m.sec_fw_action_js_challenge,
	connection_close: m.sec_fw_action_connection_close,
	log: m.sec_fw_action_log
};

/** Protections Cloudflare à l'origine du blocage (champ `source`). */
export const FIREWALL_SOURCES: Record<string, () => string> = {
	firewallManaged: m.sec_fw_src_managed,
	firewallCustom: m.sec_fw_src_custom,
	firewallRules: m.sec_fw_src_custom,
	botFight: m.sec_fw_src_bot_fight,
	botManagement: m.sec_fw_src_bot_management,
	bic: m.sec_fw_src_bic,
	securityLevel: m.sec_fw_src_security_level,
	securitylevel: m.sec_fw_src_security_level,
	ratelimit: m.sec_fw_src_ratelimit,
	l7ddos: m.sec_fw_src_ddos,
	waf: m.sec_fw_src_waf,
	hot: m.sec_fw_src_hotlink,
	country: m.sec_fw_src_country,
	ip: m.sec_fw_src_ip,
	asn: m.sec_fw_src_asn,
	uaBlock: m.sec_fw_src_ua_block,
	zoneLockdown: m.sec_fw_src_lockdown
};

export type FirewallEvent = {
	datetime: string;
	action: string;
	source: string;
	country: string | null;
	path: string;
	method: string;
	ip: string | null;
	userAgent: string | null;
};

export type FirewallReport = {
	total: number;
	truncated: boolean;
	byAction: Array<{ key: string; count: number }>;
	bySource: Array<{ key: string; count: number }>;
	byCountry: Array<{ key: string; count: number }>;
	byPath: Array<{ key: string; count: number }>;
	recent: FirewallEvent[];
};
