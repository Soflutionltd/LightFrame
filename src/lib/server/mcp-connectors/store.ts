/**
 * LIGHTFRAME — Stockage sécurisé des connecteurs MCP distants HTTP par site.
 *
 * Chaque administrateur peut brancher ses propres serveurs MCP Streamable HTTP (Supabase, GitHub,
 * Stripe, Notion, Linear, ou tout serveur HTTPS personnalisé) directement depuis son site :
 *  - URL strictement HTTPS et filtrée anti-SSRF (aucune IP locale/privée/métadonnées cloud) ;
 *  - secret d'authentification chiffré AES-GCM dans la D1 du site (`#lib/server/backup/secret.js`) ;
 *  - aucun transit par un serveur central LightFrame (coût zéro, responsabilité du propriétaire).
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import { decryptSecret, encryptSecret } from '#lib/server/backup/secret.js';

const SECRET_PURPOSE = 'site-mcp-connector-secret';
const MAX_CONNECTORS_PER_SITE = 20;
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/;
const HEADER_NAME_RE = /^[A-Za-z][A-Za-z0-9-]{1,63}$/;
const FORBIDDEN_HEADERS = new Set([
	'host',
	'cookie',
	'content-length',
	'content-type',
	'accept',
	'origin',
	'referer',
	'x-forwarded-for',
	'x-lightframe-assertion',
	'mcp-session-id'
]);

export interface McpConnectorPreset {
	id: string;
	name: string;
	endpointUrl: string;
	authHeader: string;
	authPrefix: string;
	docsUrl: string;
}

/** Cartes pré-remplies affichées dans `/admin/connectors` (connexions directes vers les endpoints publics). */
export const MCP_CONNECTOR_PRESETS: readonly McpConnectorPreset[] = [
	{
		id: 'supabase',
		name: 'Supabase',
		endpointUrl: 'https://mcp.supabase.com/mcp',
		authHeader: 'Authorization',
		authPrefix: 'Bearer',
		docsUrl: 'https://supabase.com/docs/guides/getting-started/mcp'
	},
	{
		id: 'github',
		name: 'GitHub',
		endpointUrl: 'https://api.githubcopilot.com/mcp/',
		authHeader: 'Authorization',
		authPrefix: 'Bearer',
		docsUrl: 'https://github.com/github/github-mcp-server'
	},
	{
		id: 'stripe',
		name: 'Stripe',
		endpointUrl: 'https://mcp.stripe.com',
		authHeader: 'Authorization',
		authPrefix: 'Bearer',
		docsUrl: 'https://docs.stripe.com/mcp'
	},
	{
		id: 'notion',
		name: 'Notion',
		endpointUrl: 'https://mcp.notion.com/mcp',
		authHeader: 'Authorization',
		authPrefix: 'Bearer',
		docsUrl: 'https://developers.notion.com/docs/mcp'
	},
	{
		id: 'linear',
		name: 'Linear',
		endpointUrl: 'https://mcp.linear.app/mcp',
		authHeader: 'Authorization',
		authPrefix: 'Bearer',
		docsUrl: 'https://linear.app/docs/mcp'
	},
	{
		id: 'custom',
		name: 'Custom HTTP MCP',
		endpointUrl: '',
		authHeader: 'Authorization',
		authPrefix: 'Bearer',
		docsUrl: 'https://modelcontextprotocol.io/specification'
	}
];

export interface SiteMcpConnector {
	id: string;
	siteId: string;
	slug: string;
	name: string;
	endpointUrl: string;
	authHeader: string;
	authPrefix: string;
	hasSecret: boolean;
	secretHint: string;
	enabled: boolean;
	lastStatus: 'ok' | 'error' | null;
	lastError: string | null;
	lastCheckedAt: string | null;
	toolCount: number;
	createdBy: string | null;
	createdAt: string;
	updatedAt: string;
}

export interface ResolvedSiteMcpConnector extends SiteMcpConnector {
	secret: string | null;
}

interface ConnectorRow {
	id: string;
	site_id: string;
	slug: string;
	name: string;
	endpoint_url: string;
	auth_header: string;
	auth_prefix: string;
	secret_enc: string | null;
	secret_hint: string;
	enabled: number;
	last_status: string | null;
	last_error: string | null;
	last_checked_at: string | null;
	tool_count: number;
	created_by: string | null;
	created_at: string;
	updated_at: string;
}

export class McpConnectorConfigError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'McpConnectorConfigError';
	}
}

function isPrivateIpv4(hostname: string): boolean {
	const match = hostname.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
	if (!match) return false;
	const parts = match.slice(1).map((n) => Number(n));
	if (parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
	const [a, b] = parts;
	if (a === 0 || a === 10 || a === 127) return true;
	if (a === 169 && b === 254) return true;
	if (a === 172 && b >= 16 && b <= 31) return true;
	if (a === 192 && b === 168) return true;
	if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
	return false;
}

function isBlockedHostname(rawHost: string): boolean {
	const host = rawHost.toLowerCase().replace(/^\[|\]$/g, '');
	if (!host) return true;
	if (
		host === 'localhost' ||
		host.endsWith('.localhost') ||
		host.endsWith('.local') ||
		host.endsWith('.internal') ||
		host.endsWith('.home.arpa') ||
		host === 'metadata.google.internal'
	) {
		return true;
	}
	if (isPrivateIpv4(host)) return true;
	// IPv6 loopback, unique local (fc/fd), link-local (fe80..febf), IPv4-mapped
	if (host.includes(':')) {
		if (
			host === '::1' ||
			host === '::' ||
			host.startsWith('fc') ||
			host.startsWith('fd') ||
			host.startsWith('fe8') ||
			host.startsWith('fe9') ||
			host.startsWith('fea') ||
			host.startsWith('feb') ||
			host.startsWith('::ffff:')
		) {
			return true;
		}
	}
	// Refuse bare hostnames without a dot (except public IPv6 checked above)
	if (!host.includes('.') && !host.includes(':')) return true;
	return false;
}

/** Valide strictement une URL de serveur MCP distant HTTPS (anti-SSRF). */
export function validateConnectorUrl(raw: string): string {
	const trimmed = raw.trim();
	if (!trimmed || trimmed.length > 500) {
		throw new McpConnectorConfigError('Invalid MCP endpoint URL.');
	}
	let url: URL;
	try {
		url = new URL(trimmed);
	} catch {
		throw new McpConnectorConfigError('Invalid MCP endpoint URL.');
	}
	if (url.protocol !== 'https:') {
		throw new McpConnectorConfigError('MCP connector endpoints must use HTTPS.');
	}
	if (url.username || url.password) {
		throw new McpConnectorConfigError('Credentials in the URL are not allowed. Use the authentication field.');
	}
	if (isBlockedHostname(url.hostname)) {
		throw new McpConnectorConfigError('Private, local, or internal hostnames are blocked for security.');
	}
	return url.toString();
}

export function normalizeConnectorSlug(raw: string): string {
	const slug = raw
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 48);
	if (!SLUG_RE.test(slug)) {
		throw new McpConnectorConfigError('Invalid connector slug.');
	}
	return slug;
}

export function validateAuthHeader(raw: string): string {
	const trimmed = raw.trim() || 'Authorization';
	if (!HEADER_NAME_RE.test(trimmed) || FORBIDDEN_HEADERS.has(trimmed.toLowerCase())) {
		throw new McpConnectorConfigError(`Authentication header "${trimmed}" is not allowed.`);
	}
	return trimmed;
}

export function validateAuthPrefix(raw: string): string {
	const trimmed = raw.trim();
	if (trimmed.length > 32 || /[\r\n]/.test(trimmed)) {
		throw new McpConnectorConfigError('Invalid authentication prefix.');
	}
	return trimmed;
}

function makeSecretHint(secret: string): string {
	const trimmed = secret.trim();
	if (trimmed.length <= 4) return '****';
	return `...${trimmed.slice(-4)}`;
}

function toConnector(row: ConnectorRow): SiteMcpConnector {
	return {
		id: row.id,
		siteId: row.site_id,
		slug: row.slug,
		name: row.name,
		endpointUrl: row.endpoint_url,
		authHeader: row.auth_header,
		authPrefix: row.auth_prefix,
		hasSecret: Boolean(row.secret_enc),
		secretHint: row.secret_hint,
		enabled: Boolean(row.enabled),
		lastStatus: row.last_status === 'ok' || row.last_status === 'error' ? row.last_status : null,
		lastError: row.last_error,
		lastCheckedAt: row.last_checked_at,
		toolCount: Number(row.tool_count ?? 0),
		createdBy: row.created_by,
		createdAt: row.created_at,
		updatedAt: row.updated_at
	};
}

export async function listMcpConnectors(d1: D1Like, siteId: string, onlyEnabled = false): Promise<SiteMcpConnector[]> {
	const sql = onlyEnabled
		? 'SELECT * FROM site_mcp_connectors WHERE site_id = ?1 AND enabled = 1 ORDER BY name ASC'
		: 'SELECT * FROM site_mcp_connectors WHERE site_id = ?1 ORDER BY name ASC';
	const { results } = await d1.prepare(sql).bind(siteId).all<ConnectorRow>();
	return (results ?? []).map(toConnector);
}

export async function getMcpConnectorBySlug(d1: D1Like, siteId: string, slugOrId: string): Promise<SiteMcpConnector | null> {
	const needle = slugOrId.trim().toLowerCase();
	if (!needle) return null;
	const row = await d1
		.prepare('SELECT * FROM site_mcp_connectors WHERE site_id = ?1 AND (lower(slug) = ?2 OR id = ?3) LIMIT 1')
		.bind(siteId, needle, slugOrId.trim())
		.first<ConnectorRow>();
	return row ? toConnector(row) : null;
}

export async function resolveMcpConnector(
	d1: D1Like,
	siteId: string,
	slugOrId: string,
	appSecret: string
): Promise<ResolvedSiteMcpConnector | null> {
	const needle = slugOrId.trim().toLowerCase();
	if (!needle) return null;
	const row = await d1
		.prepare('SELECT * FROM site_mcp_connectors WHERE site_id = ?1 AND (lower(slug) = ?2 OR id = ?3) LIMIT 1')
		.bind(siteId, needle, slugOrId.trim())
		.first<ConnectorRow>();
	if (!row) return null;
	const secret = row.secret_enc ? await decryptSecret(row.secret_enc, appSecret, SECRET_PURPOSE) : null;
	return { ...toConnector(row), secret };
}

export interface UpsertMcpConnectorInput {
	siteId: string;
	name: string;
	slug?: string;
	endpointUrl: string;
	authHeader?: string;
	authPrefix?: string;
	/** Undefined = conserve le secret existant ; chaîne vide = efface le secret ; non vide = chiffre et enregistre. */
	secret?: string;
	enabled?: boolean;
	userId?: string | null;
}

export async function upsertMcpConnector(
	d1: D1Like,
	input: UpsertMcpConnectorInput,
	appSecret: string
): Promise<SiteMcpConnector> {
	const name = input.name.trim();
	if (!name || name.length > 80) {
		throw new McpConnectorConfigError('Connector name must be between 1 and 80 characters.');
	}
	const slug = normalizeConnectorSlug(input.slug?.trim() || name);
	const endpointUrl = validateConnectorUrl(input.endpointUrl);
	const authHeader = validateAuthHeader(input.authHeader ?? 'Authorization');
	const authPrefix = validateAuthPrefix(input.authPrefix ?? 'Bearer');

	const existing = await d1
		.prepare('SELECT * FROM site_mcp_connectors WHERE site_id = ?1 AND slug = ?2')
		.bind(input.siteId, slug)
		.first<ConnectorRow>();

	if (!existing) {
		const countRow = await d1
			.prepare('SELECT COUNT(*) AS total FROM site_mcp_connectors WHERE site_id = ?1')
			.bind(input.siteId)
			.first<{ total: number }>();
		if (Number(countRow?.total ?? 0) >= MAX_CONNECTORS_PER_SITE) {
			throw new McpConnectorConfigError(`Maximum of ${MAX_CONNECTORS_PER_SITE} MCP connectors per site reached.`);
		}
	}

	let secretEnc = existing?.secret_enc ?? null;
	let secretHint = existing?.secret_hint ?? '';
	if (input.secret !== undefined) {
		const trimmed = input.secret.trim();
		if (!trimmed) {
			secretEnc = null;
			secretHint = '';
		} else {
			secretEnc = await encryptSecret(trimmed, appSecret, SECRET_PURPOSE);
			secretHint = makeSecretHint(trimmed);
		}
	}

	const nowIso = new Date().toISOString();
	const id = existing?.id ?? crypto.randomUUID();
	const enabled = input.enabled === undefined ? (existing ? existing.enabled : 1) : input.enabled ? 1 : 0;

	await d1
		.prepare(
			`INSERT INTO site_mcp_connectors (
				id, site_id, slug, name, endpoint_url, auth_header, auth_prefix, secret_enc, secret_hint,
				enabled, created_by, created_at, updated_at
			) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12)
			ON CONFLICT(site_id, slug) DO UPDATE SET
				name = excluded.name,
				endpoint_url = excluded.endpoint_url,
				auth_header = excluded.auth_header,
				auth_prefix = excluded.auth_prefix,
				secret_enc = excluded.secret_enc,
				secret_hint = excluded.secret_hint,
				enabled = excluded.enabled,
				updated_at = excluded.updated_at`
		)
		.bind(
			id,
			input.siteId,
			slug,
			name,
			endpointUrl,
			authHeader,
			authPrefix,
			secretEnc,
			secretHint,
			enabled,
			input.userId ?? null,
			nowIso
		)
		.run();

	const saved = await getMcpConnectorBySlug(d1, input.siteId, slug);
	if (!saved) throw new McpConnectorConfigError('Unable to save MCP connector.');
	return saved;
}

export async function toggleMcpConnector(d1: D1Like, siteId: string, id: string, enabled: boolean): Promise<void> {
	await d1
		.prepare('UPDATE site_mcp_connectors SET enabled = ?1, updated_at = ?2 WHERE site_id = ?3 AND id = ?4')
		.bind(enabled ? 1 : 0, new Date().toISOString(), siteId, id)
		.run();
}

export async function deleteMcpConnector(d1: D1Like, siteId: string, id: string): Promise<void> {
	await d1.prepare('DELETE FROM site_mcp_connectors WHERE site_id = ?1 AND id = ?2').bind(siteId, id).run();
}

export async function recordConnectorCheck(
	d1: D1Like,
	siteId: string,
	id: string,
	outcome: { ok: true; toolCount: number } | { ok: false; error: string }
): Promise<void> {
	const nowIso = new Date().toISOString();
	if (outcome.ok) {
		await d1
			.prepare(
				`UPDATE site_mcp_connectors
				 SET last_status = 'ok', last_error = NULL, last_checked_at = ?1, tool_count = ?2, updated_at = ?1
				 WHERE site_id = ?3 AND id = ?4`
			)
			.bind(nowIso, outcome.toolCount, siteId, id)
			.run();
	} else {
		await d1
			.prepare(
				`UPDATE site_mcp_connectors
				 SET last_status = 'error', last_error = ?1, last_checked_at = ?2, updated_at = ?2
				 WHERE site_id = ?3 AND id = ?4`
			)
			.bind(outcome.error.slice(0, 400), nowIso, siteId, id)
			.run();
	}
}
