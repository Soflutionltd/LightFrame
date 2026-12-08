/**
 * LIGHTFRAME — Redirections et adresses introuvables (D1).
 *
 * Une redirection ne s'applique qu'aux adresses qui répondent 404 : une page publiée
 * l'emporte toujours, si bien qu'une redirection oubliée ne peut pas masquer du contenu.
 */
import type { D1Like } from './d1-adapter';
import { postUrlPath } from '#lib/utils/blog.js';
import { m } from '#lib/paraglide/messages.js';

export type RedirectStatus = 301 | 302;
export type RedirectSource = 'manual' | 'auto';

export interface Redirect {
	id: string;
	site_id: string;
	from_path: string;
	to_path: string;
	status_code: RedirectStatus;
	source: RedirectSource;
	hits: number;
	last_hit_at: string | null;
	created_at: string;
}

export interface NotFoundPath {
	path: string;
	hits: number;
	referrer: string | null;
	first_seen_at: string;
	last_seen_at: string;
}

/** Préfixes qui ne sont jamais des pages du site (administration, API, fichiers). */
const RESERVED_PREFIXES = ['/app', '/admin', '/api', '/_app', '/r2', '/lf-preview', '/lf-product', '/lf-speed', '/setup', '/updates'];
const RESERVED_PATHS = ['/', '/sitemap.xml', '/robots.txt'];
const NOT_FOUND_CAP = 1000;
const NOT_FOUND_RETENTION_DAYS = 90;

const nowIso = () => new Date().toISOString();

/** Forme canonique d'un chemin : encodage d'URL, sans barre finale ni paramètres. */
export function normalizePath(raw: string): string {
	const trimmed = raw.trim();
	if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
		throw new Error(m.seo_err_path_slash());
	}
	const pathname = new URL(trimmed, 'https://lightframe.invalid').pathname.replace(/\/{2,}/g, '/');
	return pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
}

export function isReserved(path: string): boolean {
	return (
		RESERVED_PATHS.includes(path) ||
		RESERVED_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))
	);
}

/** Cible d'une redirection : chemin du site, ou adresse web complète. */
export function normalizeTarget(raw: string): string {
	const trimmed = raw.trim();
	if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
		const [path, query = ''] = trimmed.split(/\?(.*)/s, 2);
		return query ? `${normalizePath(path)}?${query}` : normalizePath(path);
	}
	let url: URL;
	try {
		url = new URL(trimmed);
	} catch {
		throw new Error(m.seo_err_target());
	}
	if (url.protocol !== 'https:' && url.protocol !== 'http:') {
		throw new Error(m.seo_err_target());
	}
	return url.href;
}

export function validateRedirect(fromRaw: string, toRaw: string): { from: string; to: string } {
	const from = normalizePath(fromRaw);
	if (from.length > 300) throw new Error(m.seo_err_from_long());
	if (isReserved(from)) throw new Error(m.seo_err_reserved());
	const to = normalizeTarget(toRaw);
	if (to.length > 500) throw new Error(m.seo_err_to_long());
	if (to === from) throw new Error(m.seo_err_same());
	return { from, to };
}

/** Adresse publique d'une page, ou `null` pour une page technique (`_templates/…`). */
export function pageUrlPath(page: { slug: string; is_homepage: boolean }): string | null {
	if (page.is_homepage) return '/';
	const slug = page.slug.replace(/^\/+|\/+$/g, '');
	if (!slug || slug.split('/').some((segment) => segment.startsWith('_'))) return null;
	return normalizePath(`/${slug}`);
}

export function artworkUrlPath(slug: string): string {
	return normalizePath(`/oeuvres/${encodeURIComponent(slug)}`);
}

/** Adresse publique d'une œuvre, ou `null` tant qu'elle est en brouillon. */
export function publicArtworkPath(artwork: { status: string; slug?: string | null }): string | null {
	return artwork.status !== 'draft' && artwork.slug ? artworkUrlPath(artwork.slug) : null;
}

/** Adresse publique d'un article, ou `null` tant qu'il est en brouillon. */
export function publicPostPath(post: { status: string; slug?: string | null }): string | null {
	return post.status === 'published' && post.slug ? normalizePath(postUrlPath(post.slug)) : null;
}

export async function findRedirect(
	db: D1Like,
	siteId: string,
	path: string
): Promise<Pick<Redirect, 'id' | 'to_path' | 'status_code'> | null> {
	return db
		.prepare('SELECT id, to_path, status_code FROM redirects WHERE site_id = ? AND from_path = ?')
		.bind(siteId, path)
		.first<Pick<Redirect, 'id' | 'to_path' | 'status_code'>>();
}

export async function recordRedirectHit(db: D1Like, id: string): Promise<void> {
	await db
		.prepare('UPDATE redirects SET hits = hits + 1, last_hit_at = ? WHERE id = ?')
		.bind(nowIso(), id)
		.run();
}

/**
 * Crée ou remplace la redirection `from` → `to`, sans chaîne ni boucle :
 * les redirections qui menaient à `from` mènent désormais directement à `to`.
 */
export async function saveRedirect(
	db: D1Like,
	input: { siteId: string; from: string; to: string; status?: RedirectStatus; source: RedirectSource }
): Promise<void> {
	let target = input.to;
	if (target.startsWith('/')) {
		const next = await findRedirect(db, input.siteId, target.split('?')[0]);
		if (next?.to_path === input.from) {
			throw new Error(m.seo_err_loop());
		}
		if (next) target = next.to_path;
	}

	await db
		.prepare(
			`INSERT INTO redirects (id, site_id, from_path, to_path, status_code, source, hits, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, 0, ?)
			 ON CONFLICT (site_id, from_path) DO UPDATE SET
			   to_path = excluded.to_path, status_code = excluded.status_code, source = excluded.source`
		)
		.bind(crypto.randomUUID(), input.siteId, input.from, target, input.status ?? 301, input.source, nowIso())
		.run();
	await db
		.prepare('UPDATE redirects SET to_path = ? WHERE site_id = ? AND to_path = ?')
		.bind(target, input.siteId, input.from)
		.run();
	await db
		.prepare('DELETE FROM redirects WHERE site_id = ? AND from_path = to_path')
		.bind(input.siteId)
		.run();
	await db
		.prepare('DELETE FROM not_found_paths WHERE site_id = ? AND path = ?')
		.bind(input.siteId, input.from)
		.run();
}

/** Redirection automatique quand l'adresse d'un contenu en ligne change. */
export async function redirectMovedPath(db: D1Like, siteId: string, from: string | null, to: string | null) {
	if (!from || !to || from === to || isReserved(from)) return;
	// Le contenu occupe désormais `to` : une redirection qui en partait n'a plus lieu d'être.
	await db.prepare('DELETE FROM redirects WHERE site_id = ? AND from_path = ?').bind(siteId, to).run();
	await saveRedirect(db, { siteId, from, to, source: 'auto' });
}

export async function listRedirects(db: D1Like, siteId: string): Promise<Redirect[]> {
	const { results } = await db
		.prepare('SELECT * FROM redirects WHERE site_id = ? ORDER BY created_at DESC')
		.bind(siteId)
		.all<Redirect>();
	return results ?? [];
}

export async function getRedirect(db: D1Like, siteId: string, id: string): Promise<Redirect | null> {
	return db.prepare('SELECT * FROM redirects WHERE site_id = ? AND id = ?').bind(siteId, id).first<Redirect>();
}

/** Supprime une redirection et la rend, pour pouvoir l'annuler ; `null` si elle n'existait plus. */
export async function deleteRedirect(db: D1Like, siteId: string, id: string): Promise<Redirect | null> {
	const existing = await getRedirect(db, siteId, id);
	if (!existing) return null;
	await db.prepare('DELETE FROM redirects WHERE site_id = ? AND id = ?').bind(siteId, id).run();
	return existing;
}

/**
 * Annulation d'une suppression : la redirection revient telle quelle (visites et date comprises),
 * sauf si une autre occupe déjà son ancienne adresse entre-temps.
 */
export async function restoreRedirect(
	db: D1Like,
	siteId: string,
	redirect: Pick<Redirect, 'id' | 'from_path' | 'to_path' | 'status_code' | 'source' | 'hits' | 'last_hit_at' | 'created_at'>
): Promise<boolean> {
	const { from, to } = validateRedirect(redirect.from_path, redirect.to_path);
	const inserted = await db
		.prepare(
			`INSERT OR IGNORE INTO redirects (id, site_id, from_path, to_path, status_code, source, hits, last_hit_at, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`
		)
		.bind(
			redirect.id,
			siteId,
			from,
			to,
			redirect.status_code === 302 ? 302 : 301,
			redirect.source === 'auto' ? 'auto' : 'manual',
			Math.max(0, Math.trunc(redirect.hits) || 0),
			redirect.last_hit_at,
			redirect.created_at
		)
		.first<{ id: string }>();
	return inserted !== null;
}

/** Les robots qui sondent des failles PHP et les fichiers statiques ne méritent pas d'être listés. */
export function shouldLogNotFound(path: string): boolean {
	if (path.length > 300 || isReserved(path)) return false;
	if (/(wp-|wordpress|xmlrpc|phpmyadmin|cgi-bin|\.env|\.git)/i.test(path)) return false;
	const last = path.slice(path.lastIndexOf('/') + 1);
	return !/\.[a-z0-9]{1,5}$/i.test(last) || /\.html?$/i.test(last);
}

export async function recordNotFound(
	db: D1Like,
	siteId: string,
	path: string,
	referrer: string | null
): Promise<void> {
	const ts = nowIso();
	const updated = await db
		.prepare(
			`UPDATE not_found_paths SET hits = hits + 1, last_seen_at = ?, referrer = COALESCE(?, referrer)
			 WHERE site_id = ? AND path = ? RETURNING path`
		)
		.bind(ts, referrer, siteId, path)
		.first<{ path: string }>();
	if (updated) return;
	await db
		.prepare(
			`INSERT OR IGNORE INTO not_found_paths (site_id, path, hits, referrer, first_seen_at, last_seen_at)
			 SELECT ?, ?, 1, ?, ?, ?
			 WHERE (SELECT COUNT(*) FROM not_found_paths WHERE site_id = ?) < ?`
		)
		.bind(siteId, path, referrer, ts, ts, siteId, NOT_FOUND_CAP)
		.run();
}

/** Adresses introuvables des 90 derniers jours, les plus demandées d'abord. */
export async function listNotFound(db: D1Like, siteId: string): Promise<NotFoundPath[]> {
	const cutoff = new Date(Date.now() - NOT_FOUND_RETENTION_DAYS * 86_400_000).toISOString();
	await db
		.prepare('DELETE FROM not_found_paths WHERE site_id = ? AND last_seen_at < ?')
		.bind(siteId, cutoff)
		.run();
	const { results } = await db
		.prepare(
			`SELECT path, hits, referrer, first_seen_at, last_seen_at FROM not_found_paths
			 WHERE site_id = ? AND path NOT IN (SELECT from_path FROM redirects WHERE site_id = ?)
			 ORDER BY hits DESC, last_seen_at DESC LIMIT 200`
		)
		.bind(siteId, siteId)
		.all<NotFoundPath>();
	return results ?? [];
}

export async function dismissNotFound(db: D1Like, siteId: string, path: string): Promise<void> {
	await db.prepare('DELETE FROM not_found_paths WHERE site_id = ? AND path = ?').bind(siteId, path).run();
}
