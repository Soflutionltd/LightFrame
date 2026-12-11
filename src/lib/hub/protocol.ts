/**
 * LIGHTFRAME — Shared Hub protocol v1 types & tolerant parsers.
 *
 * Strictly additive: a newer Hub must always read payloads from older LightFrame instances
 * without failing when optional fields are absent.
 */

export const HUB_PROTOCOL_VERSION = 1;
export const HUB_PULL_TOKEN_PREFIX = 'lfh_';
export const HUB_PUSH_TOKEN_PREFIX = 'lfhp_';
export const HUB_SSO_TICKET_PREFIX = 'lfhsso_';

export type HubHealthLevel = 'healthy' | 'warning' | 'critical';
export type HubUpdateMode = 'fleet' | 'self' | 'manual';

export interface HubExtensionStatus {
	id: string;
	name: string;
	kind: 'builtin' | 'linked';
	version: string | null;
	installedAt: string | null;
	healthScore: number;
	healthLevel: HubHealthLevel;
}

export interface HubAlert {
	code: string;
	severity: 'warning' | 'critical';
	detail?: string;
}

export interface HubSiteStatus {
	protocolVersion: number;
	siteId: string;
	siteName: string;
	siteSlug: string;
	siteUrl: string;
	monoSite: boolean;
	isPublished: boolean;
	installedVersion: string;
	installedAt: string | null;
	latestVersion: string | null;
	outdated: boolean;
	updateKind: 'patch' | 'minor' | 'major' | null;
	updateMode: HubUpdateMode;
	latestMigration: string | null;
	healthScore: number;
	healthLevel: HubHealthLevel;
	extensions: HubExtensionStatus[];
	lastBackupAt: string | null;
	backupFrequency: 'off' | 'daily' | 'weekly';
	securityCriticalCount: number;
	securityWarningCount: number;
	twoFactorEnabledCount: number;
	memberCount: number;
	pageCount: number;
	postCount: number;
	speedIssueCount: number | null;
	linkedRole: 'admin' | 'owner';
	ssoAllowed: boolean;
	alerts: HubAlert[];
	collectedAt: string;
}

export interface HubHeartbeatPayload {
	protocolVersion: number;
	linkId: string;
	status: HubSiteStatus;
}

export interface HubPairExchangeRequest {
	code: string;
	hubName: string;
	hubOrigin?: string;
	pushToken?: string;
}

export interface HubPairExchangeResponse {
	protocolVersion: number;
	linkId: string;
	siteId: string;
	siteName: string;
	siteSlug: string;
	siteUrl: string;
	pullToken: string;
	allowSso: boolean;
	linkedRole: 'admin' | 'owner';
	status: HubSiteStatus;
}

export interface HubSsoResponse {
	protocolVersion: number;
	redeemUrl: string;
	expiresAt: string;
}

function asString(value: unknown, fallback = ''): string {
	return typeof value === 'string' ? value : fallback;
}

function asNullableString(value: unknown): string | null {
	return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function asNumber(value: unknown, fallback = 0): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function asBool(value: unknown, fallback = false): boolean {
	return typeof value === 'boolean' ? value : fallback;
}

function asHealthLevel(value: unknown, score: number): HubHealthLevel {
	if (value === 'healthy' || value === 'warning' || value === 'critical') return value;
	if (score >= 80) return 'healthy';
	if (score >= 50) return 'warning';
	return 'critical';
}

/** Tolerant parser for a HubSiteStatus received from any v1 LightFrame instance. */
export function parseHubSiteStatus(raw: unknown): HubSiteStatus | null {
	if (!raw || typeof raw !== 'object') return null;
	const data = raw as Record<string, unknown>;
	const siteId = asNullableString(data.siteId);
	const siteName = asNullableString(data.siteName);
	const installedVersion = asNullableString(data.installedVersion);
	if (!siteId || !siteName || !installedVersion) return null;

	const healthScore = Math.max(0, Math.min(100, Math.round(asNumber(data.healthScore, 100))));
	const rawExtensions = Array.isArray(data.extensions) ? data.extensions : [];
	const extensions: HubExtensionStatus[] = [];
	for (const entry of rawExtensions) {
		if (!entry || typeof entry !== 'object') continue;
		const item = entry as Record<string, unknown>;
		const id = asNullableString(item.id);
		const name = asNullableString(item.name);
		if (!id || !name) continue;
		const score = Math.max(0, Math.min(100, Math.round(asNumber(item.healthScore, 100))));
		extensions.push({
			id,
			name,
			kind: item.kind === 'linked' ? 'linked' : 'builtin',
			version: asNullableString(item.version),
			installedAt: asNullableString(item.installedAt),
			healthScore: score,
			healthLevel: asHealthLevel(item.healthLevel, score)
		});
	}

	const rawAlerts = Array.isArray(data.alerts) ? data.alerts : [];
	const alerts: HubAlert[] = [];
	for (const entry of rawAlerts) {
		if (!entry || typeof entry !== 'object') continue;
		const item = entry as Record<string, unknown>;
		const code = asNullableString(item.code);
		if (!code) continue;
		alerts.push({
			code,
			severity: item.severity === 'critical' ? 'critical' : 'warning',
			...(asNullableString(item.detail) ? { detail: asNullableString(item.detail)! } : {})
		});
	}

	const updateMode =
		data.updateMode === 'fleet' || data.updateMode === 'self' || data.updateMode === 'manual'
			? data.updateMode
			: 'manual';
	const updateKind =
		data.updateKind === 'patch' || data.updateKind === 'minor' || data.updateKind === 'major'
			? data.updateKind
			: null;
	const backupFrequency =
		data.backupFrequency === 'daily' || data.backupFrequency === 'weekly' ? data.backupFrequency : 'off';

	return {
		protocolVersion: asNumber(data.protocolVersion, HUB_PROTOCOL_VERSION),
		siteId,
		siteName,
		siteSlug: asString(data.siteSlug),
		siteUrl: asString(data.siteUrl),
		monoSite: asBool(data.monoSite),
		isPublished: asBool(data.isPublished),
		installedVersion,
		installedAt: asNullableString(data.installedAt),
		latestVersion: asNullableString(data.latestVersion),
		outdated: asBool(data.outdated),
		updateKind,
		updateMode,
		latestMigration: asNullableString(data.latestMigration),
		healthScore,
		healthLevel: asHealthLevel(data.healthLevel, healthScore),
		extensions,
		lastBackupAt: asNullableString(data.lastBackupAt),
		backupFrequency,
		securityCriticalCount: Math.max(0, Math.round(asNumber(data.securityCriticalCount))),
		securityWarningCount: Math.max(0, Math.round(asNumber(data.securityWarningCount))),
		twoFactorEnabledCount: Math.max(0, Math.round(asNumber(data.twoFactorEnabledCount))),
		memberCount: Math.max(0, Math.round(asNumber(data.memberCount))),
		pageCount: Math.max(0, Math.round(asNumber(data.pageCount))),
		postCount: Math.max(0, Math.round(asNumber(data.postCount))),
		speedIssueCount:
			typeof data.speedIssueCount === 'number' && Number.isFinite(data.speedIssueCount)
				? Math.max(0, Math.round(data.speedIssueCount))
				: null,
		linkedRole: data.linkedRole === 'owner' ? 'owner' : 'admin',
		ssoAllowed: asBool(data.ssoAllowed),
		alerts,
		collectedAt: asNullableString(data.collectedAt) ?? new Date().toISOString()
	};
}
