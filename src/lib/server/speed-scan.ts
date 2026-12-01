/**
 * LIGHTFRAME - Vitesse : diagnostic maison des pages du site, enregistré en base.
 *
 * Le CMS relit le HTML public de ses propres pages (sans session : ce que voit un visiteur) et y
 * applique les règles de `speed-diagnostic`. Aucun appel à un service tiers, aucun quota : tout le
 * site peut être analysé d'un coup, et chaque page l'est à nouveau à sa publication.
 */
import { waitUntil } from 'cloudflare:workers';
import type { D1Like } from '#lib/db/d1-adapter.js';
import { getServerD1, getServerDb } from '#lib/db/server.js';
import { isPublicHost, siteOrigin } from '#lib/server/indexnow.js';
import { issueCount, scanPageHtml } from '#lib/server/speed-diagnostic.js';
import type { Site } from '#lib/types/site.js';
import type { SpeedIssue, SpeedScan } from '#lib/types/speed.js';

/** Au-delà, la page n'est pas lue : un HTML de cette taille est déjà un défaut, et le lire coûterait trop. */
const MAX_HTML_BYTES = 3_000_000;
const SCAN_TIMEOUT_MS = 15_000;
/** Pages lues en même temps : le CMS se sert lui-même, inutile de se charger davantage. */
const SCAN_CONCURRENCY = 4;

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
		issues: JSON.parse(row.issues) as SpeedIssue[]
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

/** Lit le HTML public d'une page, sans cookie ni session, et y applique les règles maison. */
export async function scanPage(input: { origin: string; path: string; fetchFn: typeof fetch; now?: Date }): Promise<SpeedScan> {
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
	return { path: input.path, scannedAt: (input.now ?? new Date()).toISOString(), ...scanned };
}

export async function saveSpeedScan(db: D1Like, siteId: string, scan: SpeedScan): Promise<void> {
	await db
		.prepare(
			`INSERT INTO speed_scans (site_id, path, html_bytes, images, scripts, stylesheets, issue_count, issues, scanned_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
			 ON CONFLICT (site_id, path) DO UPDATE SET
			   html_bytes = excluded.html_bytes, images = excluded.images, scripts = excluded.scripts,
			   stylesheets = excluded.stylesheets, issue_count = excluded.issue_count, issues = excluded.issues,
			   scanned_at = excluded.scanned_at`
		)
		.bind(siteId, scan.path, scan.htmlBytes, scan.images, scan.scripts, scan.stylesheets, issueCount(scan), JSON.stringify(scan.issues), scan.scannedAt)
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
}): Promise<{ scanned: number; failed: Array<{ path: string; code: SpeedScanFailure }> }> {
	const queue = [...input.paths];
	const outcome = { scanned: 0, failed: [] as Array<{ path: string; code: SpeedScanFailure }> };
	const worker = async () => {
		for (let path = queue.shift(); path !== undefined; path = queue.shift()) {
			try {
				const scan = await scanPage({ origin: input.origin, path, fetchFn: input.fetchFn, now: input.now?.() });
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
