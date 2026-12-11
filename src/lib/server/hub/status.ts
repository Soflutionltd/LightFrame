/**
 * LIGHTFRAME — High-performance site status snapshot & scheduled Hub heartbeat push.
 *
 * Collects version, build date, D1 migration state, core & extension health, backup freshness,
 * security scan alerts, 2FA coverage, and content counts using lightweight D1 queries.
 */

import type { D1Like } from '#lib/db/d1-adapter.js';
import type { Site } from '#lib/types/index.js';
import {
	HUB_PROTOCOL_VERSION,
	type HubAlert,
	type HubExtensionStatus,
	type HubHeartbeatPayload,
	type HubSiteStatus
} from '#lib/hub/protocol.js';
import { EXTENSIONS } from '#lib/extensions/index.js';
import { activeLinkedScreens, linkedScreenSlug } from '#lib/extensions/linked-screens.js';
import { evaluateBuiltInHealth, evaluateCoreHealth, scoreToLevel } from '#lib/extensions/health.js';
import { compareVersions, updateKind } from '#lib/utils/semver.js';
import {
	fetchLatestRelease,
	getAutoUpdate,
	installedAt,
	installedVersion,
	listUpdateRuns,
	resolveUpdateMode
} from '#lib/server/updates.js';
import { isSiteInstance } from '#lib/server/site-loader.js';
import { listPushableHubLinks, recordHubPushResult, resolveSiteRole, type HubLinkRecord } from './links.js';
import { roleAtLeast } from '#lib/utils/site-roles.js';

const BACKUP_STALE_DAYS = 8;
const PUSH_TIMEOUT_MS = 5_000;

export interface BuildHubStatusOptions {
	contentDb: D1Like;
	authDb: D1Like | null;
	site: Site;
	link: Pick<HubLinkRecord, 'allowSso'>;
	origin: string;
	effectiveRole: 'admin' | 'owner';
	/** Optional overrides for deterministic testing without network calls. */
	latestVersionOverride?: string | null;
	now?: number;
}

async function safeCount(db: D1Like, sql: string, params: unknown[]): Promise<number> {
	try {
		const row = await db.prepare(sql).bind(...params).first<{ total: number }>();
		return Number(row?.total ?? 0);
	} catch {
		return 0;
	}
}

export async function buildHubSiteStatus(options: BuildHubStatusOptions): Promise<HubSiteStatus> {
	const { contentDb, authDb, site, link, origin, effectiveRole } = options;
	const now = options.now ?? Date.now();
	const currentVersion = installedVersion();

	const [
		installedDate,
		updateModeValue,
		autoUpdate,
		runs,
		latestReleaseVersion,
		latestMigrationRow,
		lastBackupRow,
		backupSettingsRow,
		latestSecurityRow,
		pageCount,
		postCount,
		speedRow,
		memberRows
	] = await Promise.all([
		installedAt().catch(() => null),
		resolveUpdateMode().catch(() => 'manual' as const),
		getAutoUpdate().catch(() => false),
		listUpdateRuns().catch(() => []),
		options.latestVersionOverride !== undefined
			? Promise.resolve(options.latestVersionOverride)
			: fetchLatestRelease()
					.then((rel) => rel.version)
					.catch(() => null),
		contentDb
			.prepare('SELECT name FROM d1_migrations ORDER BY name DESC LIMIT 1')
			.first<{ name: string }>()
			.catch(() => null),
		contentDb
			.prepare(
				`SELECT finished_at FROM backup_runs
				 WHERE site_id = ?1 AND kind = 'backup' AND state = 'done'
				 ORDER BY finished_at DESC LIMIT 1`
			)
			.bind(site.id)
			.first<{ finished_at: string | null }>()
			.catch(() => null),
		contentDb
			.prepare('SELECT frequency FROM backup_settings WHERE site_id = ?1')
			.bind(site.id)
			.first<{ frequency: string }>()
			.catch(() => null),
		authDb
			? authDb
					.prepare('SELECT findings FROM security_scans WHERE site_id = ?1 ORDER BY created_at DESC LIMIT 1')
					.bind(site.id)
					.first<{ findings: string }>()
					.catch(() => null)
			: Promise.resolve(null),
		safeCount(contentDb, 'SELECT COUNT(*) AS total FROM pages WHERE site_id = ?1', [site.id]),
		safeCount(contentDb, 'SELECT COUNT(*) AS total FROM posts WHERE site_id = ?1', [site.id]),
		contentDb
			.prepare('SELECT SUM(issue_count) AS total, COUNT(*) AS scanned FROM speed_scans WHERE site_id = ?1')
			.bind(site.id)
			.first<{ total: number | null; scanned: number }>()
			.catch(() => null),
		contentDb
			.prepare('SELECT user_id FROM site_members WHERE site_id = ?1')
			.bind(site.id)
			.all<{ user_id: string }>()
			.then((res) => res.results ?? [])
			.catch(() => [])
	]);

	// Member count & 2FA coverage
	const memberIds = new Set<string>([site.user_id, ...memberRows.map((row) => row.user_id)]);
	let twoFactorEnabledCount = 0;
	if (authDb && memberIds.size > 0) {
		for (const uid of memberIds) {
			const row = await authDb
				.prepare('SELECT twoFactorEnabled FROM user WHERE id = ?1')
				.bind(uid)
				.first<{ twoFactorEnabled: number | boolean | null }>()
				.catch(() => null);
			if (row?.twoFactorEnabled === 1 || row?.twoFactorEnabled === true) {
				twoFactorEnabledCount += 1;
			}
		}
	}

	// Security findings counts
	let securityCriticalCount = 0;
	let securityWarningCount = 0;
	if (latestSecurityRow?.findings) {
		try {
			const parsed = JSON.parse(latestSecurityRow.findings) as Array<{ level?: string }>;
			if (Array.isArray(parsed)) {
				for (const item of parsed) {
					if (item?.level === 'critical') securityCriticalCount += 1;
					else if (item?.level === 'warning') securityWarningCount += 1;
				}
			}
		} catch {
			// Ignore malformed JSON from old scans.
		}
	}

	// Core & extensions health
	const lastRunFailed = runs[0]?.conclusion === 'failure';
	const outdated =
		latestReleaseVersion !== null && compareVersions(currentVersion, latestReleaseVersion) < 0;
	const kind = outdated && latestReleaseVersion ? updateKind(currentVersion, latestReleaseVersion) : null;

	const coreHealth = evaluateCoreHealth({
		installedVersion: currentVersion,
		latestVersion: latestReleaseVersion,
		autoUpdate,
		lastRunFailed
	});

	const enabledIds = new Set<string>(site.extensions ?? []);
	const extensions: HubExtensionStatus[] = [];

	for (const ext of EXTENSIONS) {
		if (!enabledIds.has(ext.id)) continue;
		const builtInHealth = evaluateBuiltInHealth({
			coreHealth,
			updatedAt: installedDate ?? new Date(now).toISOString(),
			now
		});
		extensions.push({
			id: ext.id,
			name: ext.name,
			kind: 'builtin',
			version: currentVersion,
			installedAt: installedDate,
			healthScore: builtInHealth.score,
			healthLevel: builtInHealth.level
		});
	}

	const activeScreens = activeLinkedScreens(site.linked_screens ?? []);
	for (const screen of activeScreens) {
		const screenVersion = screen.version ?? null;
		const score = screenVersion ? 95 : 75;
		extensions.push({
			id: linkedScreenSlug(screen, activeScreens),
			name: screen.label,
			kind: 'linked',
			version: screenVersion,
			installedAt: screen.installedAt ?? null,
			healthScore: score,
			healthLevel: scoreToLevel(score)
		});
	}

	// Aggregate site-wide health score (0..100) + actionable alerts
	const alerts: HubAlert[] = [];
	let score = coreHealth.score;

	if (outdated && latestReleaseVersion) {
		alerts.push({
			code: kind === 'major' ? 'core_major_outdated' : 'core_outdated',
			severity: kind === 'major' ? 'critical' : 'warning',
			detail: latestReleaseVersion
		});
	}

	if (securityCriticalCount > 0) {
		score -= Math.min(35, securityCriticalCount * 20);
		alerts.push({ code: 'security_critical', severity: 'critical', detail: String(securityCriticalCount) });
	} else if (securityWarningCount > 0) {
		score -= Math.min(15, securityWarningCount * 5);
		alerts.push({ code: 'security_warning', severity: 'warning', detail: String(securityWarningCount) });
	}

	const lastBackupAt = lastBackupRow?.finished_at ?? null;
	const backupFrequency =
		backupSettingsRow?.frequency === 'daily' || backupSettingsRow?.frequency === 'weekly'
			? backupSettingsRow.frequency
			: 'off';

	if (!lastBackupAt) {
		score -= 10;
		alerts.push({ code: 'no_backup', severity: 'warning' });
	} else {
		const backupAgeDays = (now - Date.parse(lastBackupAt)) / (24 * 60 * 60 * 1000);
		if (Number.isFinite(backupAgeDays) && backupAgeDays > BACKUP_STALE_DAYS) {
			score -= 10;
			alerts.push({ code: 'backup_stale', severity: 'warning', detail: String(Math.floor(backupAgeDays)) });
		}
	}

	if (memberIds.size > 0 && twoFactorEnabledCount < memberIds.size) {
		const missing2fa = memberIds.size - twoFactorEnabledCount;
		score -= Math.min(10, missing2fa * 5);
		alerts.push({ code: 'members_without_2fa', severity: 'warning', detail: String(missing2fa) });
	}

	const healthScore = Math.max(0, Math.min(100, Math.round(score)));
	const cleanOrigin = origin.replace(/\/$/, '');
	const monoSite = isSiteInstance();
	const siteUrl = monoSite ? cleanOrigin : `${cleanOrigin}/s/${site.slug}`;

	return {
		protocolVersion: HUB_PROTOCOL_VERSION,
		siteId: site.id,
		siteName: site.name,
		siteSlug: site.slug,
		siteUrl,
		monoSite,
		isPublished: site.is_published,
		installedVersion: currentVersion,
		installedAt: installedDate,
		latestVersion: latestReleaseVersion,
		outdated,
		updateKind: kind,
		updateMode: updateModeValue,
		latestMigration: latestMigrationRow?.name ?? null,
		healthScore,
		healthLevel: scoreToLevel(healthScore),
		extensions,
		lastBackupAt,
		backupFrequency,
		securityCriticalCount,
		securityWarningCount,
		twoFactorEnabledCount,
		memberCount: memberIds.size,
		pageCount,
		postCount,
		speedIssueCount: speedRow && speedRow.scanned > 0 ? Number(speedRow.total ?? 0) : null,
		linkedRole: effectiveRole,
		ssoAllowed: link.allowSso,
		alerts,
		collectedAt: new Date(now).toISOString()
	};
}

/**
 * Called by the hourly cron (`POST /api/internal/hub-cron`) to push fresh snapshots
 * directly from each linked site to its agency Hub (`POST <hubOrigin>/api/v1/heartbeat`).
 */
export async function pushHubHeartbeats(input: {
	contentDb: D1Like;
	authDb: D1Like | null;
	getSite: (siteId: string) => Promise<Site | null>;
	instanceSecret: string;
	publicOrigin: string;
	fetchImpl?: typeof fetch;
}): Promise<{ pushed: number; failed: number; skipped: number }> {
	const links = await listPushableHubLinks(input.contentDb, input.instanceSecret);
	const doFetch = input.fetchImpl ?? fetch;
	let pushed = 0;
	let failed = 0;
	let skipped = 0;

	for (const link of links) {
		if (!link.hubOrigin || !link.pushToken) {
			skipped += 1;
			continue;
		}
		const role = await resolveSiteRole(input.contentDb, link.siteId, link.userId);
		if (!role || !roleAtLeast(role, 'admin')) {
			skipped += 1;
			continue;
		}
		const site = await input.getSite(link.siteId);
		if (!site) {
			skipped += 1;
			continue;
		}

		try {
			const status = await buildHubSiteStatus({
				contentDb: input.contentDb,
				authDb: input.authDb,
				site,
				link,
				origin: input.publicOrigin,
				effectiveRole: role === 'owner' ? 'owner' : 'admin'
			});
			const payload: HubHeartbeatPayload = {
				protocolVersion: HUB_PROTOCOL_VERSION,
				linkId: link.id,
				status
			};
			const controller = new AbortController();
			const timer = setTimeout(() => controller.abort(), PUSH_TIMEOUT_MS);
			try {
				const res = await doFetch(`${link.hubOrigin}/api/v1/heartbeat`, {
					method: 'POST',
					headers: {
						'content-type': 'application/json',
						authorization: `Bearer ${link.pushToken}`,
						'x-hub-link-id': link.id
					},
					body: JSON.stringify(payload),
					signal: controller.signal
				});
				if (!res.ok) {
					await recordHubPushResult(input.contentDb, link.id, `HTTP ${res.status}`);
					failed += 1;
				} else {
					await recordHubPushResult(input.contentDb, link.id, null);
					pushed += 1;
				}
			} finally {
				clearTimeout(timer);
			}
		} catch (err) {
			const message = err instanceof Error ? err.message : 'push_error';
			await recordHubPushResult(input.contentDb, link.id, message);
			failed += 1;
		}
	}

	return { pushed, failed, skipped };
}
