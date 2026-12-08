/**
 * LIGHTFRAME - Vitesse : diagnostic maison des pages du site, enregistré en base.
 *
 * Le CMS relit le HTML public de ses propres pages (sans session : ce que voit un visiteur) et y
 * applique les règles de `speed-diagnostic` et les contrôles de `speed-checks`. Le robots.txt et la
 * version `http://` du site sont lus une fois par lot. Aucun appel à un service tiers, aucun quota :
 * tout le site peut être analysé d'un coup, et chaque page l'est à nouveau à sa publication.
 */
import { waitUntil } from 'cloudflare:workers';
import type { D1Like } from '#lib/db/d1-adapter.js';
import { getServerD1, getServerDb } from '#lib/db/server.js';
import { isPublicHost, siteOrigin } from '#lib/server/indexnow.js';
import { auditSeoPage, scanSeoHtml, siteFactsOf } from 'lightframe-audit';
import { checkPage, type PageContext } from '#lib/server/speed-checks.js';
import { issueCount, scanPageHtml } from '#lib/server/speed-diagnostic.js';
import { cmsPageFindings, cmsPageIssues } from '#lib/server/seo-cms-checks.js';
import type { PageSeoScan } from '#lib/types/seo-audit.js';
import type { Site } from '#lib/types/site.js';
import type { SpeedCheck, SpeedIssue, SpeedScan } from '#lib/types/speed.js';

/** Au-delà, la page n'est pas lue : un HTML de cette taille est déjà un défaut, et le lire coûterait trop. */
const MAX_HTML_BYTES = 3_000_000;
const SCAN_TIMEOUT_MS = 15_000;
/** Pages lues en même temps : le CMS se sert lui-même, inutile de se charger davantage. */
const SCAN_CONCURRENCY = 4;
/** Google ne lit que les 500 premiers Kio d'un robots.txt. */
const MAX_ROBOTS_BYTES = 500 * 1024;
const CONTEXT_TIMEOUT_MS = 10_000;
/** Liens internes inconnus vérifiés au plus par page : chaque vérification rend une page du site. */
const MAX_LINK_CHECKS = 10;
const LINK_TIMEOUT_MS = 10_000;
/** Un chemin terminé par une extension est un fichier (image, PDF) : il n'est pas une page à vérifier. */
const FILE_PATH = /\.[a-z0-9]{2,5}$/i;

/** Ce qui vaut pour toutes les pages d'un site : son robots.txt et la redirection de sa version `http://`. */
export type SiteContext = Pick<PageContext, 'robots' | 'httpRedirects'>;

export type SpeedScanFailure = 'unreachable' | 'not_html' | 'too_large';

export class SpeedScanError extends Error {
	constructor(readonly code: SpeedScanFailure) {
		super(code);
		this.name = 'SpeedScanError';
	}
}

type ScanRow = {
	path: string;
	html_bytes: number;
	images: number;
	scripts: number;
	stylesheets: number;
	issues: string;
	checks: string | null;
	seo: string | null;
	scanned_at: string;
};

function scanOf(row: ScanRow): SpeedScan {
	return {
		path: row.path,
		scannedAt: row.scanned_at,
		htmlBytes: row.html_bytes,
		images: row.images,
		scripts: row.scripts,
		stylesheets: row.stylesheets,
		issues: JSON.parse(row.issues) as SpeedIssue[],
		checks: row.checks === null ? null : (JSON.parse(row.checks) as SpeedCheck[]),
		seo: row.seo === null ? null : (JSON.parse(row.seo) as PageSeoScan)
	};
}

/**
 * Adresse à laquelle le CMS relit ses propres pages ; `null` si elle ne doit pas être relue.
 * L'adresse de la requête en cours est le CMS lui-même. Un domaine personnalisé est une valeur
 * saisie : il n'est relu que s'il est public, jamais un hôte local ou une adresse IP.
 */
export function scanOrigin(site: Pick<Site, 'custom_domain'>, requestOrigin: string): string | null {
	const origin = siteOrigin(site, requestOrigin);
	if (origin === requestOrigin) return origin;
	return URL.canParse(origin) && isPublicHost(new URL(origin).hostname) ? origin : null;
}

function bareHost(url: string): string {
	return new URL(url).hostname.replace(/^www\./, '');
}

/**
 * Lit ce qui vaut pour tout le site : le robots.txt (Lighthouse le tient pour absent en 4xx, en
 * erreur en 5xx ou injoignable) et la redirection de la version `http://` vers `https://`.
 */
export async function siteContext(origin: string, fetchFn: typeof fetch): Promise<SiteContext> {
	const readRobots = async (): Promise<SiteContext['robots']> => {
		try {
			const response = await fetchFn(new URL('/robots.txt', origin).href, {
				credentials: 'omit',
				redirect: 'follow',
				signal: AbortSignal.timeout(CONTEXT_TIMEOUT_MS)
			});
			if (!response.ok) return { status: response.status, content: '' };
			const content = await response.text();
			return { status: response.status, content: content.slice(0, MAX_ROBOTS_BYTES) };
		} catch {
			return null;
		}
	};
	const readRedirect = async (): Promise<boolean | null> => {
		const url = new URL(origin);
		if (url.protocol !== 'https:') return null;
		url.protocol = 'http:';
		try {
			const response = await fetchFn(url.href, { credentials: 'omit', redirect: 'manual', signal: AbortSignal.timeout(CONTEXT_TIMEOUT_MS) });
			const location = response.headers.get('location') ?? '';
			return response.status >= 300 && response.status < 400 && URL.canParse(location, url.href) && new URL(location, url.href).protocol === 'https:';
		} catch {
			// Version en clair injoignable : rien ne permet de juger, le contrôle n'est pas noté.
			return null;
		}
	};
	const [robots, httpRedirects] = await Promise.all([readRobots(), readRedirect()]);
	return { robots, httpRedirects };
}

/**
 * Liens internes de la page vers des chemins que le site ne connaît pas : chacun est demandé, et
 * compté introuvable s'il répond 404 ou 410. Une erreur réseau ne prouve rien : le lien est gardé.
 */
export async function brokenInternalLinks(links: readonly string[], knownPaths: ReadonlySet<string>, origin: string, fetchFn: typeof fetch): Promise<string[]> {
	const siteOrigin = new URL(origin).origin;
	// A path such as `//other.host/x` resolves to another host: only the site itself is ever read.
	const candidates = links
		.filter((path) => !knownPaths.has(path) && !FILE_PATH.test(path) && new URL(path, siteOrigin).origin === siteOrigin)
		.slice(0, MAX_LINK_CHECKS);
	const broken: string[] = [];
	for (const path of candidates) {
		try {
			const response = await fetchFn(new URL(path, siteOrigin).href, {
				credentials: 'omit',
				redirect: 'follow',
				headers: { accept: 'text/html' },
				signal: AbortSignal.timeout(LINK_TIMEOUT_MS)
			});
			if (response.status === 404 || response.status === 410) broken.push(path);
		} catch {
			// Injoignable : rien ne permet de dire que la page n'existe pas.
		}
	}
	return broken;
}

/** Audit SEO d'une page, à partir du HTML déjà lu pour son diagnostic. */
async function seoScanOf(html: string, finalUrl: string, input: { origin: string; fetchFn: typeof fetch; knownPaths?: ReadonlySet<string> }, site: SiteContext): Promise<PageSeoScan> {
	const facts = scanSeoHtml(html, finalUrl);
	const findings = cmsPageFindings(html, finalUrl);
	const siteFacts = siteFactsOf(facts);
	const robotsTxt = site.robots?.status === 200 ? site.robots.content : undefined;
	return {
		facts: siteFacts,
		issues: [...auditSeoPage(facts, { robotsTxt }), ...cmsPageIssues(facts, findings)],
		hasIcon: findings.hasIcon,
		brokenLinks: input.knownPaths ? await brokenInternalLinks(siteFacts.links, input.knownPaths, input.origin, input.fetchFn) : null
	};
}

/**
 * Lit le HTML public d'une page, sans cookie ni session, et y applique les règles maison. `site` :
 * contexte du site déjà lu pour le lot ; sans lui, la page le lit elle-même. `knownPaths` : chemins
 * publiés du site ; quand il est donné, les autres liens internes de la page sont vérifiés.
 */
export async function scanPage(input: {
	origin: string;
	path: string;
	fetchFn: typeof fetch;
	now?: Date;
	site?: SiteContext;
	knownPaths?: ReadonlySet<string>;
}): Promise<SpeedScan> {
	const url = new URL(input.path, input.origin).href;
	let response: Response;
	try {
		response = await input.fetchFn(url, {
			credentials: 'omit',
			redirect: 'follow',
			headers: { accept: 'text/html' },
			signal: AbortSignal.timeout(SCAN_TIMEOUT_MS)
		});
	} catch {
		throw new SpeedScanError('unreachable');
	}
	if (!response.ok) throw new SpeedScanError('unreachable');
	// Une redirection vers `www.` reste le site ; vers un autre domaine, ce n'est plus sa page.
	const finalUrl = response.url || url;
	if (bareHost(finalUrl) !== bareHost(url)) throw new SpeedScanError('unreachable');
	if (!(response.headers.get('content-type') ?? '').includes('text/html')) throw new SpeedScanError('not_html');
	// Taille annoncée refusée avant lecture ; taille réelle recomptée ensuite (l'en-tête peut manquer).
	if (Number(response.headers.get('content-length')) > MAX_HTML_BYTES) throw new SpeedScanError('too_large');
	const html = await response.text();
	const scanned = scanPageHtml(html, finalUrl);
	if (scanned.htmlBytes > MAX_HTML_BYTES) throw new SpeedScanError('too_large');
	// Seule, une page lit aussi le contexte du site ; en lot, il est lu une fois pour toutes.
	const site = input.site ?? (await siteContext(input.origin, input.fetchFn));
	const context: PageContext = { ...site, contentType: response.headers.get('content-type') ?? '', robotsHeader: response.headers.get('x-robots-tag') };
	const checks = checkPage(html, finalUrl, context);
	const seo = await seoScanOf(html, finalUrl, input, site);
	return { path: input.path, scannedAt: (input.now ?? new Date()).toISOString(), ...scanned, checks, seo };
}

export async function saveSpeedScan(db: D1Like, siteId: string, scan: SpeedScan): Promise<void> {
	await db
		.prepare(
			`INSERT INTO speed_scans (site_id, path, html_bytes, images, scripts, stylesheets, issue_count, issues, checks, seo, scanned_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			 ON CONFLICT (site_id, path) DO UPDATE SET
			   html_bytes = excluded.html_bytes, images = excluded.images, scripts = excluded.scripts,
			   stylesheets = excluded.stylesheets, issue_count = excluded.issue_count, issues = excluded.issues,
			   checks = excluded.checks, seo = excluded.seo, scanned_at = excluded.scanned_at`
		)
		.bind(
			siteId,
			scan.path,
			scan.htmlBytes,
			scan.images,
			scan.scripts,
			scan.stylesheets,
			issueCount(scan),
			JSON.stringify(scan.issues),
			scan.checks === null ? null : JSON.stringify(scan.checks),
			scan.seo === null ? null : JSON.stringify(scan.seo),
			scan.scannedAt
		)
		.run();
}

/** Diagnostic enregistré d'une page ; `null` si elle n'a pas été analysée. */
export async function pageSpeedScan(db: D1Like, siteId: string, path: string): Promise<SpeedScan | null> {
	const row = await db.prepare('SELECT * FROM speed_scans WHERE site_id = ? AND path = ?').bind(siteId, path).first<ScanRow>();
	return row ? scanOf(row) : null;
}

/** Diagnostics enregistrés du site, par chemin. */
export async function siteSpeedScans(db: D1Like, siteId: string): Promise<Map<string, SpeedScan>> {
	const rows = await db.prepare('SELECT * FROM speed_scans WHERE site_id = ?').bind(siteId).all<ScanRow>();
	return new Map((rows.results ?? []).map((row) => [row.path, scanOf(row)]));
}

/** Oublie les diagnostics des pages qui ne sont plus publiées : la vue d'ensemble ne montre que le site actuel. */
export async function pruneSpeedScans(db: D1Like, siteId: string, livePaths: string[]): Promise<void> {
	const live = new Set(livePaths);
	const rows = await db.prepare('SELECT path FROM speed_scans WHERE site_id = ?').bind(siteId).all<{ path: string }>();
	for (const row of rows.results ?? []) {
		if (!live.has(row.path)) await db.prepare('DELETE FROM speed_scans WHERE site_id = ? AND path = ?').bind(siteId, row.path).run();
	}
}

/**
 * Analyse les pages données, quelques-unes à la fois, et enregistre ce qui a réussi.
 * L'échec d'une page (injoignable, pas du HTML) n'empêche jamais les autres.
 */
export async function scanSitePages(input: {
	db: D1Like;
	siteId: string;
	origin: string;
	paths: string[];
	fetchFn: typeof fetch;
	now?: () => Date;
	/** Chemins publiés du site : les liens internes vers d'autres chemins sont alors vérifiés. */
	knownPaths?: readonly string[];
}): Promise<{ scanned: number; failed: Array<{ path: string; code: SpeedScanFailure }> }> {
	const queue = [...input.paths];
	const outcome = { scanned: 0, failed: [] as Array<{ path: string; code: SpeedScanFailure }> };
	if (queue.length === 0) return outcome;
	const site = await siteContext(input.origin, input.fetchFn);
	const knownPaths = input.knownPaths ? new Set(input.knownPaths) : undefined;
	const worker = async () => {
		for (let path = queue.shift(); path !== undefined; path = queue.shift()) {
			try {
				const scan = await scanPage({ origin: input.origin, path, fetchFn: input.fetchFn, now: input.now?.(), site, knownPaths });
				// Sans liste des chemins publiés, les liens n'ont pas été vérifiés : la dernière vérification reste.
				if (!knownPaths && scan.seo) scan.seo.brokenLinks = (await pageSpeedScan(input.db, input.siteId, path))?.seo?.brokenLinks ?? null;
				await saveSpeedScan(input.db, input.siteId, scan);
				outcome.scanned += 1;
			} catch (cause) {
				if (!(cause instanceof SpeedScanError)) console.error('[speed-scan] page', path, cause);
				outcome.failed.push({ path, code: cause instanceof SpeedScanError ? cause.code : 'unreachable' });
			}
		}
	};
	await Promise.all(Array.from({ length: Math.min(SCAN_CONCURRENCY, queue.length) }, worker));
	return outcome;
}

/** Après la publication d'une page : son diagnostic maison est refait en arrière-plan. */
export function scheduleSpeedScan(siteId: string, requestOrigin: string, path: string | null, fetchFn: typeof fetch): void {
	const db = getServerD1();
	if (!db || !path) return;
	const task = (async () => {
		const site = await getServerDb().getSite(siteId);
		const origin = site ? scanOrigin(site, requestOrigin) : null;
		if (!origin) return;
		await scanSitePages({ db, siteId, origin, paths: [path], fetchFn });
	})().catch((cause) => console.error('[speed-scan] après publication', cause));
	waitUntil(task);
}
