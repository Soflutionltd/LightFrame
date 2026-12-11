/**
 * LIGHTFRAME - Sécurité du site (admin) : état des protections, contrôle automatique,
 * attaques arrêtées par Cloudflare, sondes des robots, journal et appareils connectés.
 * Réservé aux administrateurs : le journal contient les adresses IP et e-mails des membres.
 */
import { env } from 'cloudflare:workers';
import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { getAuth } from '#lib/server/auth-instance.js';
import { isEmailConfigured } from '#lib/server/email.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { isSiteInstance } from '#lib/server/site-loader.js';
import { turnstileSiteKey } from '#lib/server/turnstile.js';
import { fetchLatestRelease, installedVersion, instanceSlug } from '#lib/server/updates.js';
import { FirewallError, fetchFirewallEvents, summarizeFirewall } from '#lib/server/security/cloudflare-firewall.js';
import { scanSites } from '#lib/server/security/cron.js';
import {
	countSecurityEvents,
	listSecurityEvents,
	LOCK_FAILURES,
	LOCK_MINUTES,
	recordSecurityEvent,
	requestContext,
	securityDb,
	type SecurityScope
} from '#lib/server/security/events.js';
import { probeSummary } from '#lib/server/security/probes.js';
import { latestScan, siteMembers, usersById } from '#lib/server/security/scan.js';
import { listSiteHubLinks } from '#lib/server/hub/links.js';
import { compareVersions } from '#lib/utils/semver.js';
import { findingText } from '#lib/security-findings.js';
import type { FirewallReport, ProtectionCheck } from '#lib/types/security.js';
import { m } from '#lib/paraglide/messages.js';

const RANGES = [7, 30, 180] as const;
/** Cloudflare garde 31 jours d'événements et n'en rend pas plus de 30 à la fois. */
const FIREWALL_MAX_DAYS = 30;
const SCAN_FRESH_HOURS = 2;
/** Même valeur que `rateLimit.customRules` de lib/auth.ts pour la connexion et le code de vérification. */
const SIGN_IN_PER_MINUTE = 5;

type SessionRow = { id: string; createdAt: string; updatedAt: string; ipAddress: string | null; userAgent: string | null };

function envString(key: string): string | null {
	const value = env[key];
	return typeof value === 'string' && value.trim() ? value.trim() : null;
}

async function firewallReport(days: number): Promise<{ report: FirewallReport | null; error: string | null }> {
	const token = envString('CF_SECURITY_TOKEN');
	const zoneId = envString('CF_ZONE_ID');
	if (!token || !zoneId) return { report: null, error: null };
	const until = new Date();
	const since = new Date(until.getTime() - Math.min(days, FIREWALL_MAX_DAYS) * 86_400_000);
	try {
		const { events, truncated } = await fetchFirewallEvents({ token, zoneId, since, until });
		return { report: summarizeFirewall(events, truncated), error: null };
	} catch (err) {
		if (err instanceof FirewallError) return { report: null, error: err.message };
		throw err;
	}
}

async function versionCheck(): Promise<ProtectionCheck> {
	const installed = installedVersion();
	if (!instanceSlug()) {
		return { id: 'version', label: m.sec_p_version(), status: 'warning', detail: m.sec_p_version_outside({ version: installed }) };
	}
	try {
		const latest = await fetchLatestRelease();
		const behind = compareVersions(installed, latest.version) < 0;
		return {
			id: 'version',
			label: m.sec_p_version(),
			status: behind ? 'warning' : 'ok',
			detail: behind
				? m.sec_p_version_behind({ installed, latest: latest.version })
				: m.sec_p_version_current({ version: installed })
		};
	} catch {
		return { id: 'version', label: m.sec_p_version(), status: 'warning', detail: m.sec_p_version_unknown({ version: installed }) };
	}
}

export const load: PageServerLoad = async ({ params, locals, url }) => {
	const { site, userId, role } = await requireSiteAccess({ locals }, params.siteId, 'admin');
	const content = getServerD1();
	const auth = securityDb();
	if (!content || !auth) return { available: false as const };

	const requested = Number(url.searchParams.get('days'));
	const days = RANGES.find((range) => range === requested) ?? 7;
	const now = new Date();
	const since = new Date(now.getTime() - days * 86_400_000).toISOString();
	const mono = isSiteInstance();

	const members = await siteMembers(content, site);
	const users = await usersById(auth, members.map((member) => member.user_id));
	const scope: SecurityScope = { siteId: site.id, userIds: members.map((member) => member.user_id), includeAnonymous: mono };

	const [events, counts, probes, scan, version, sessions, firewall, hubLinks] = await Promise.all([
		listSecurityEvents(auth, scope, { since, limit: 500 }),
		countSecurityEvents(auth, scope, ['login_failed', 'twofa_failed', 'login_locked', 'rate_limited', 'upload_refused', 'access_denied'], since),
		mono ? probeSummary(auth, since.slice(0, 10)) : Promise.resolve(null),
		latestScan(auth, site.id),
		versionCheck(),
		auth
			.prepare('SELECT id, createdAt, updatedAt, ipAddress, userAgent FROM session WHERE userId = ? AND expiresAt > ? ORDER BY updatedAt DESC')
			.bind(userId, now.toISOString())
			.all<SessionRow>(),
		firewallReport(days),
		listSiteHubLinks(content, auth, { siteId: site.id, viewerUserId: userId, viewerRole: role })
	]);

	const withTwoFactor = members.filter((member) => users.get(member.user_id)?.twoFactorEnabled === 1).length;
	const activeKeys = await content
		.prepare(
			`SELECT COUNT(*) AS n FROM api_keys WHERE revoked_at IS NULL
			 AND (site_id = ? OR (site_id IS NULL AND user_id IN (${scope.userIds.map(() => '?').join(', ')})))`
		)
		.bind(site.id, ...scope.userIds)
		.first<{ n: number }>();
	const scanAgeHours = scan ? (now.getTime() - new Date(scan.createdAt).getTime()) / 3_600_000 : null;
	const turnstile = Boolean(turnstileSiteKey(env) && envString('TURNSTILE_SECRET_KEY'));
	const emailReady = await isEmailConfigured(env);
	const firewallLinked = Boolean(envString('CF_SECURITY_TOKEN') && envString('CF_ZONE_ID'));

	const protections: ProtectionCheck[] = [
		{
			id: 'no-code',
			label: m.sec_p_nocode(),
			status: 'ok',
			detail: m.sec_p_nocode_detail()
		},
		{
			id: 'twofa',
			label: m.sec_p_twofa(),
			status: withTwoFactor === members.length ? 'ok' : 'warning',
			detail: m.sec_p_twofa_detail({ count: withTwoFactor, total: members.length })
		},
		{
			id: 'limiter',
			label: m.sec_p_limiter(),
			status: 'ok',
			detail: m.sec_p_limiter_detail({ perMinute: SIGN_IN_PER_MINUTE, minutes: LOCK_MINUTES, failures: LOCK_FAILURES })
		},
		{
			id: 'uploads',
			label: m.sec_p_uploads(),
			status: 'ok',
			detail: m.sec_p_uploads_detail()
		},
		{
			id: 'https',
			label: m.sec_p_https(),
			status: url.protocol === 'https:' ? 'ok' : 'warning',
			detail: url.protocol === 'https:' ? m.sec_p_https_ok() : m.sec_p_https_local()
		},
		{
			id: 'firewall',
			label: m.sec_p_firewall(),
			status: firewall.error ? 'warning' : firewallLinked ? 'ok' : 'warning',
			detail: firewall.error ? firewall.error : firewallLinked ? m.sec_p_firewall_linked() : m.sec_p_firewall_unlinked()
		},
		{
			id: 'turnstile',
			label: m.sec_p_turnstile(),
			status: turnstile ? 'ok' : 'warning',
			detail: turnstile ? m.sec_p_turnstile_ok() : m.sec_p_turnstile_missing()
		},
		{
			id: 'alerts',
			label: m.sec_p_alerts(),
			status: emailReady ? 'ok' : 'warning',
			detail: emailReady ? m.sec_p_alerts_ok() : m.sec_p_alerts_missing()
		},
		{
			id: 'scan',
			label: m.sec_p_scan(),
			status: scanAgeHours === null ? 'warning' : scanAgeHours <= SCAN_FRESH_HOURS ? 'ok' : 'warning',
			detail:
				scanAgeHours === null
					? m.sec_p_scan_pending()
					: scanAgeHours <= SCAN_FRESH_HOURS
						? m.sec_p_scan_fresh()
						: m.sec_p_scan_stale({ hours: SCAN_FRESH_HOURS })
		},
		version,
		{
			id: 'api-keys',
			label: m.sec_p_api_keys(),
			status: 'ok',
			detail: activeKeys?.n ? m.sec_p_api_keys_active({ count: activeKeys.n }) : m.sec_p_api_keys_none()
		},
		{
			id: 'signup',
			label: m.sec_p_signup(),
			status: 'ok',
			detail: mono ? m.sec_p_signup_mono() : m.sec_p_signup_multi()
		}
	];

	return {
		available: true as const,
		days,
		ranges: RANGES,
		firewallDays: Math.min(days, FIREWALL_MAX_DAYS),
		mono,
		protections,
		scan: scan
			? {
					findings: scan.findings.map((finding) => ({ key: finding.key, level: finding.level, ...findingText(finding) })),
					createdAt: scan.createdAt,
					source: scan.source
				}
			: null,
		counts,
		probes,
		events,
		firewall,
		sessions: (sessions.results ?? []).map((session) => ({
			...session,
			current: session.id === (locals.session as { id?: string } | undefined)?.id
		})),
		hubLinks
	};
};

export const actions: Actions = {
	scan: async ({ params, locals }) => {
		const { site } = await requireSiteAccess({ locals }, params.siteId ?? '', 'admin');
		const results = await scanSites('manual', site.id);
		if (!results) return fail(503, { message: m.sec_err_scan_no_db() });
		return { scanned: true };
	},
	revokeOthers: async (event) => {
		const { site, userId } = await requireSiteAccess({ locals: event.locals }, event.params.siteId ?? '', 'admin');
		const auth = getAuth(event.url.origin);
		const db = securityDb();
		if (!auth || !db) return fail(503, { message: m.sec_err_revoke_unavailable() });
		await auth.api.revokeOtherSessions({ headers: event.request.headers });
		await recordSecurityEvent(db, {
			kind: 'sessions_revoked',
			context: requestContext(event),
			siteId: site.id,
			userId,
			email: (event.locals.user as { email?: string } | undefined)?.email ?? null
		});
		return { revoked: true };
	}
};
