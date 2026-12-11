/**
 * LIGHTFRAME — Tableau de bord : santé du site et activité récente.
 *
 * Chaque contrôle lit des données déjà relevées ailleurs (vitesse, sécurité, référencement,
 * domaine, mises à jour) ; il n'en lance aucun. Un contrôle n'apparaît que pour les rôles
 * qui peuvent ouvrir l'écran correspondant.
 */

import type { D1Like } from '#lib/db/d1-adapter.js';
import { listNotFound, pageUrlPath, publicArtworkPath } from '#lib/db/redirects.js';
import { roleAtLeast, type SiteRole } from '#lib/utils/site-roles.js';
import { compareVersions } from '#lib/utils/semver.js';
import type { Artwork } from '#lib/types/content.js';
import type { Post } from '#lib/types/content.js';
import type { Page } from '#lib/types/index.js';
import type { SiteDomain } from '#lib/types/domains.js';
import { latestScan } from './security/scan';
import { getLocale } from '#lib/i18n.js';
import { m } from '#lib/paraglide/messages.js';

export type HealthStatus = 'ok' | 'warning' | 'error' | 'unknown';

export interface HealthCheck {
	id: 'speed' | 'security' | 'notFound' | 'domain' | 'updates';
	label: string;
	status: HealthStatus;
	detail: string;
	/** Écran à ouvrir, relatif à la base du site. */
	path: string;
}

/** Version installée et dernière version publiée ; `latest` vaut `null` si elle n'a pas pu être lue. */
export interface ReleaseInfo {
	installed: string;
	inFleet: boolean;
	latest: string | null;
}

export interface ActivityItem {
	id: string;
	kind: 'page' | 'post';
	title: string;
	status: 'draft' | 'published';
	updatedAt: string;
}

const DOMAIN_EXPIRY_WARNING_DAYS = 30;
const ACTIVITY_LIMIT = 6;

function formatDay(iso: string): string {
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return iso;
	return new Intl.DateTimeFormat(getLocale(), { day: 'numeric', month: 'long', year: 'numeric' }).format(date);
}

async function speedCheck(db: D1Like, siteId: string): Promise<HealthCheck> {
	const base = { id: 'speed' as const, label: m.nav_speed(), path: '/speed' };
	const row = await db
		.prepare(
			`SELECT performance, created_at FROM speed_audits
			 WHERE site_id = ? AND path = '/' AND strategy = 'mobile'
			 ORDER BY created_at DESC LIMIT 1`
		)
		.bind(siteId)
		.first<{ performance: number | null; created_at: string }>();
	if (!row) return { ...base, status: 'unknown', detail: m.health_speed_unmeasured() };
	if (row.performance === null) {
		return { ...base, status: 'warning', detail: m.health_speed_unrated({ date: formatDay(row.created_at) }) };
	}
	const status: HealthStatus = row.performance >= 90 ? 'ok' : row.performance >= 50 ? 'warning' : 'error';
	return { ...base, status, detail: m.health_speed_score({ score: row.performance, date: formatDay(row.created_at) }) };
}

async function securityCheck(security: D1Like, siteId: string): Promise<HealthCheck> {
	const base = { id: 'security' as const, label: m.nav_security(), path: '/security' };
	const scan = await latestScan(security, siteId);
	if (!scan) return { ...base, status: 'unknown', detail: m.health_security_pending() };
	const critical = scan.findings.filter((finding) => finding.level === 'critical').length;
	const warnings = scan.findings.filter((finding) => finding.level === 'warning').length;
	const date = formatDay(scan.createdAt);
	if (critical) return { ...base, status: 'error', detail: m.health_security_critical({ count: critical, date }) };
	if (warnings) return { ...base, status: 'warning', detail: m.health_security_warnings({ count: warnings, date }) };
	return { ...base, status: 'ok', detail: m.health_security_ok({ date }) };
}

type DashboardPage = Pick<Page, 'id' | 'title' | 'slug' | 'is_homepage' | 'status' | 'updated_at'>;

function livePaths(pages: DashboardPage[], artworks: Artwork[]): Set<string> {
	const paths = new Set<string>();
	for (const page of pages) {
		const path = page.status === 'published' ? pageUrlPath(page) : null;
		if (path) paths.add(path);
	}
	for (const artwork of artworks) {
		const path = publicArtworkPath(artwork);
		if (path) paths.add(path);
	}
	return paths;
}

async function notFoundCheck(db: D1Like, siteId: string, pages: DashboardPage[], artworks: Artwork[]): Promise<HealthCheck> {
	const base = { id: 'notFound' as const, label: m.health_notfound_label(), path: '/seo?onglet=notfound' };
	const live = livePaths(pages, artworks);
	const missing = (await listNotFound(db, siteId)).filter((entry) => !live.has(entry.path));
	if (missing.length === 0) return { ...base, status: 'ok', detail: m.health_notfound_ok() };
	const hits = missing.reduce((total, entry) => total + entry.hits, 0);
	return {
		...base,
		status: 'warning',
		detail: m.health_notfound_missing({
			count: missing.length,
			addresses: m.health_n_addresses({ count: missing.length }),
			visits: m.health_n_visits({ count: hits })
		})
	};
}

function domainCheck(domain: SiteDomain | null, now: Date): HealthCheck {
	const base = { id: 'domain' as const, label: m.nav_domain(), path: '/domain' };
	if (!domain) return { ...base, status: 'unknown', detail: m.health_domain_none() };
	if (domain.phase !== 'live') return { ...base, status: 'warning', detail: m.health_domain_connecting({ host: domain.hostname }) };
	const failures = domain.watch.failures ?? 0;
	if (failures > 0) {
		return { ...base, status: 'error', detail: m.health_domain_down({ host: domain.hostname, count: failures }) };
	}
	const expiresAt = domain.watch.expiresAt ? new Date(domain.watch.expiresAt) : null;
	if (expiresAt && expiresAt.getTime() - now.getTime() < DOMAIN_EXPIRY_WARNING_DAYS * 86_400_000) {
		return { ...base, status: 'warning', detail: m.health_domain_expiring({ host: domain.hostname, date: formatDay(expiresAt.toISOString()) }) };
	}
	return { ...base, status: 'ok', detail: m.health_domain_live({ host: domain.hostname }) };
}

function updatesCheck({ installed, inFleet, latest }: ReleaseInfo): HealthCheck {
	const base = { id: 'updates' as const, label: m.nav_updates(), path: '/extensions' };
	if (!inFleet) return { ...base, status: 'unknown', detail: m.health_updates_outside({ version: installed }) };
	if (!latest) return { ...base, status: 'unknown', detail: m.health_updates_unknown({ version: installed }) };
	return compareVersions(installed, latest) < 0
		? { ...base, status: 'warning', detail: m.health_updates_available({ latest, installed }) }
		: { ...base, status: 'ok', detail: m.health_updates_current({ version: installed }) };
}

export async function siteHealth(input: {
	content: D1Like;
	security: D1Like | null;
	siteId: string;
	role: SiteRole;
	pages: DashboardPage[];
	artworks: Artwork[];
	now: Date;
	/** Lus seulement pour les rôles qui voient la ligne : le domaine (propriétaire), la version (administrateur). */
	readDomain: () => Promise<SiteDomain | null>;
	readRelease: () => Promise<ReleaseInfo>;
}): Promise<HealthCheck[]> {
	const { content, security, siteId, role, pages, artworks, now } = input;
	const checks: Array<Promise<HealthCheck>> = [speedCheck(content, siteId)];
	if (roleAtLeast(role, 'admin') && security) checks.push(securityCheck(security, siteId));
	checks.push(notFoundCheck(content, siteId, pages, artworks));
	if (roleAtLeast(role, 'owner')) checks.push(input.readDomain().then((domain) => domainCheck(domain, now)));
	if (roleAtLeast(role, 'admin')) checks.push(input.readRelease().then(updatesCheck));
	return Promise.all(checks);
}

/** Derniers contenus créés ou modifiés, pages et articles mêlés ; les modèles `_…` sont exclus. */
export function recentActivity(pages: DashboardPage[], posts: Post[]): ActivityItem[] {
	const items: ActivityItem[] = [
		...pages
			.filter((page) => !page.slug.startsWith('_'))
			.map((page) => ({ id: page.id, kind: 'page' as const, title: page.title, status: page.status, updatedAt: page.updated_at })),
		...posts.map((post) => ({ id: post.id, kind: 'post' as const, title: post.title, status: post.status, updatedAt: post.updated_at }))
	];
	return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, ACTIVITY_LIMIT);
}
