/**
 * LIGHTFRAME - Audit SEO du site entier, partagé par l'écran Référencement et l'outil MCP.
 *
 * Chaque page publiée est lue par le diagnostic du CMS (`speed-scan`), qui garde ses faits et ses
 * défauts SEO. L'audit réunit ces pages, y applique les règles de site du moteur ouvert
 * `lightframe-audit` (doublons, liens cassés, pages absentes du plan du site), puis ajoute les
 * contrôles qui valent pour tout le site. Rien n'est relu à l'affichage : seules les analyses lisent
 * le réseau, et uniquement les adresses du site lui-même.
 */
import { SEO_RULES, auditSeoSite, parseSitemap, type SeoLevel } from 'lightframe-audit';
import type { D1Like } from '#lib/db/d1-adapter.js';
import type { DatabaseAdapter } from '#lib/db/types.js';
import { pageUrlPath, publicArtworkPath } from '#lib/db/redirects.js';
import { extensionAuditArtworks } from '#lib/extensions/server.js';
import { siteSpeedScans } from '#lib/server/speed-scan.js';
import type { Page } from '#lib/types/page.js';
import type {
	CmsPageRuleId,
	PageSeoRuleId,
	SeoAuditIssue,
	SeoAuditPage,
	SeoFixField,
	SiteCheck,
	SiteCheckId,
	SiteSeoAudit
} from '#lib/types/seo-audit.js';
import type { Site } from '#lib/types/site.js';

const CHECK_TIMEOUT_MS = 10_000;
/** Sitemaps lus derrière un index de sitemaps. */
const MAX_CHILD_SITEMAPS = 10;
/** Au-delà, le plan du site n'est plus gardé en entier : la règle « absente du plan » se tait. */
const MAX_SITEMAP_PATHS = 5_000;
const MAX_SITEMAP_BYTES = 5_000_000;

const CMS_PAGE_LEVELS: Record<CmsPageRuleId, SeoLevel> = {
	'jsonld-absent': 'warning',
	'image-decorative-alt': 'warning',
	'video-autoplay-uncontrolled': 'warning'
};

export const SITE_CHECK_LEVELS: Record<SiteCheckId, SeoLevel> = {
	sitemap: 'error',
	'robots-txt': 'warning',
	favicon: 'warning',
	'not-found-page': 'error',
	'share-image': 'warning'
};

const TITLE_RULES: ReadonlySet<PageSeoRuleId> = new Set(['title-missing', 'title-short', 'title-long', 'title-duplicate']);
const DESCRIPTION_RULES: ReadonlySet<PageSeoRuleId> = new Set(['description-missing', 'description-short', 'description-long', 'description-duplicate']);

/** Longueurs admises pour une correction : celles du formulaire des réglages de page. */
export const FIX_MAX_LENGTH: Record<SeoFixField, number> = { title: 200, description: 500 };

export function issueLevel(rule: PageSeoRuleId): SeoLevel {
	return rule in SEO_RULES ? SEO_RULES[rule as keyof typeof SEO_RULES].level : CMS_PAGE_LEVELS[rule as CmsPageRuleId];
}

/**
 * Champ qu'un clic sur « Corriger » peut changer, seul : le titre ou la description SEO d'une page.
 * Une œuvre, un lien, une image ou une donnée structurée se corrigent dans leur éditeur.
 */
export function fixFieldOf(rule: PageSeoRuleId, kind: SeoAuditPage['kind']): SeoFixField | null {
	if (kind !== 'page') return null;
	if (TITLE_RULES.has(rule)) return 'title';
	if (DESCRIPTION_RULES.has(rule)) return 'description';
	return null;
}

export type SeoAuditTarget = Pick<SeoAuditPage, 'path' | 'label' | 'kind' | 'editId' | 'seo'>;

/** Pages publiées du site et œuvres en ligne : ce que l'audit couvre. */
export async function seoAuditTargets(db: DatabaseAdapter, site: Pick<Site, 'id' | 'extensions'>): Promise<SeoAuditTarget[]> {
	const [pages, artworks] = await Promise.all([db.getPages(site.id), extensionAuditArtworks(db, site)]);
	const targets: SeoAuditTarget[] = [];
	for (const page of pages as Page[]) {
		const path = page.status === 'published' ? pageUrlPath(page) : null;
		if (path) targets.push({ path, label: page.title, kind: 'page', editId: page.id, seo: { title: page.seo?.title ?? '', description: page.seo?.description ?? '' } });
	}
	targets.sort((a, b) => Number(b.path === '/') - Number(a.path === '/'));
	for (const artwork of artworks) {
		const path = publicArtworkPath(artwork);
		if (path) targets.push({ path, label: artwork.title, kind: 'artwork', editId: artwork.id, seo: null });
	}
	return targets;
}

/** Contrôles du site qui demandent de lire une adresse, et le plan du site lu au passage. */
export type FetchedSiteChecks = { checks: SiteCheck[]; sitemapPaths: string[] };

async function readUrl(url: string, fetchFn: typeof fetch): Promise<Response | null> {
	try {
		return await fetchFn(url, { credentials: 'omit', redirect: 'follow', signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) });
	} catch {
		return null;
	}
}

async function sitemapLocations(url: string, fetchFn: typeof fetch): Promise<{ status: number | null; locations: string[] }> {
	const response = await readUrl(url, fetchFn);
	if (!response) return { status: null, locations: [] };
	if (!response.ok) return { status: response.status, locations: [] };
	const sitemap = parseSitemap((await response.text()).slice(0, MAX_SITEMAP_BYTES));
	if (!sitemap.index) return { status: response.status, locations: sitemap.locations };
	// Child sitemaps are read only on the site's own host.
	const host = new URL(url).origin;
	const sameHost = sitemap.locations.filter((child) => URL.canParse(child) && new URL(child).origin === host);
	const children = await Promise.all(sameHost.slice(0, MAX_CHILD_SITEMAPS).map((child) => sitemapLocations(child, fetchFn)));
	return { status: response.status, locations: children.flatMap((child) => child.locations) };
}

function pathOfLocation(location: string, origin: string): string | null {
	if (!URL.canParse(location)) return null;
	const url = new URL(location);
	if (url.hostname.replace(/^www\./, '') !== new URL(origin).hostname.replace(/^www\./, '')) return null;
	const path = url.pathname.replace(/\/+$/, '');
	return path === '' ? '/' : path;
}

/**
 * Lit le plan du site, le robots.txt et une adresse qui n'existe pas (elle doit répondre 404, sinon
 * les moteurs indexent une page vide à chaque adresse inventée). Une adresse injoignable laisse le
 * contrôle sans verdict.
 */
export async function fetchSiteChecks(origin: string, fetchFn: typeof fetch): Promise<FetchedSiteChecks> {
	const [sitemap, robots, missing] = await Promise.all([
		sitemapLocations(new URL('/sitemap.xml', origin).href, fetchFn),
		readUrl(new URL('/robots.txt', origin).href, fetchFn),
		readUrl(new URL(`/lf-audit-${crypto.randomUUID()}`, origin).href, fetchFn)
	]);
	const sitemapPaths = [...new Set(sitemap.locations.map((location) => pathOfLocation(location, origin)).filter((path): path is string => path !== null))];
	const checks: SiteCheck[] = [
		{
			id: 'sitemap',
			passed: sitemap.status === null ? null : sitemap.status === 200 && sitemapPaths.length > 0,
			detail: sitemap.status === 200 ? String(sitemapPaths.length) : sitemap.status === null ? null : `HTTP ${sitemap.status}`
		},
		{ id: 'robots-txt', passed: robots === null ? null : robots.status === 200, detail: robots === null ? null : `HTTP ${robots.status}` },
		{ id: 'not-found-page', passed: missing === null ? null : missing.status === 404, detail: missing === null ? null : `HTTP ${missing.status}` }
	];
	return { checks, sitemapPaths: sitemapPaths.slice(0, MAX_SITEMAP_PATHS) };
}

type StoredRow = { checks: string; checked_at: string };
type StoredSiteChecks = FetchedSiteChecks & { checkedAt: string };

export async function saveSiteChecks(db: D1Like, siteId: string, fetched: FetchedSiteChecks, now = new Date()): Promise<void> {
	await db
		.prepare(
			`INSERT INTO seo_site_checks (site_id, checks, checked_at) VALUES (?, ?, ?)
			 ON CONFLICT (site_id) DO UPDATE SET checks = excluded.checks, checked_at = excluded.checked_at`
		)
		.bind(siteId, JSON.stringify(fetched), now.toISOString())
		.run();
}

export async function loadSiteChecks(db: D1Like, siteId: string): Promise<StoredSiteChecks | null> {
	const row = await db.prepare('SELECT checks, checked_at FROM seo_site_checks WHERE site_id = ?').bind(siteId).first<StoredRow>();
	if (!row) return null;
	return { ...(JSON.parse(row.checks) as FetchedSiteChecks), checkedAt: row.checked_at };
}

/**
 * Audit du site à partir des analyses enregistrées. Une page sans analyse SEO est comptée dans
 * `unscanned` ; les règles qui comparent les pages entre elles ne portent que sur les pages lues.
 */
export async function siteSeoAudit(input: {
	db: D1Like;
	site: Pick<Site, 'id' | 'favicon_url' | 'seo_defaults'>;
	targets: SeoAuditTarget[];
}): Promise<SiteSeoAudit> {
	const [scans, stored] = await Promise.all([siteSpeedScans(input.db, input.site.id), loadSiteChecks(input.db, input.site.id)]);
	const scanned = input.targets.flatMap((target) => {
		const seo = scans.get(target.path)?.seo;
		return seo ? [{ target, seo, scannedAt: scans.get(target.path)?.scannedAt ?? null }] : [];
	});
	const unscanned = input.targets.length - scanned.length;
	const siteIssues = auditSeoSite(
		scanned.map(({ target, seo }) => ({ path: target.path, facts: seo.facts })),
		{
			sitemapPaths: stored && stored.sitemapPaths.length < MAX_SITEMAP_PATHS ? stored.sitemapPaths : undefined,
			brokenPaths: [...new Set(scanned.flatMap(({ seo }) => seo.brokenLinks ?? []))],
			complete: unscanned === 0
		}
	);

	const pages: SeoAuditPage[] = scanned.map(({ target, seo, scannedAt }) => ({
		...target,
		scannedAt,
		issues: [...seo.issues, ...(siteIssues.get(target.path) ?? [])].map(
			(issue): SeoAuditIssue => ({ ...issue, level: issueLevel(issue.rule), fix: fixFieldOf(issue.rule, target.kind) })
		)
	}));
	const count = (page: SeoAuditPage, level: SeoLevel) => page.issues.filter((issue) => issue.level === level).length;
	pages.sort((a, b) => count(b, 'error') - count(a, 'error') || count(b, 'warning') - count(a, 'warning') || a.path.localeCompare(b.path));

	const hasIcon = Boolean(input.site.favicon_url) || scanned.some(({ seo }) => seo.hasIcon);
	const fetched = new Map((stored?.checks ?? []).map((check) => [check.id, check]));
	const unknown = (id: SiteCheckId): SiteCheck => fetched.get(id) ?? { id, passed: null, detail: null };
	const site: SiteCheck[] = [
		unknown('sitemap'),
		unknown('robots-txt'),
		{ id: 'favicon', passed: scanned.length === 0 && !input.site.favicon_url ? null : hasIcon, detail: input.site.favicon_url ?? null },
		unknown('not-found-page'),
		{ id: 'share-image', passed: Boolean(input.site.seo_defaults?.image), detail: input.site.seo_defaults?.image ?? null }
	];

	const totals: Record<SeoLevel, number> = { error: 0, warning: 0, info: 0 };
	for (const page of pages) for (const issue of page.issues) totals[issue.level] += 1;
	for (const check of site) if (check.passed === false) totals[SITE_CHECK_LEVELS[check.id]] += 1;

	return { site, siteCheckedAt: stored?.checkedAt ?? null, pages, unscanned, totals };
}
