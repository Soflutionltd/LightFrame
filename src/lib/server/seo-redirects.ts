/**
 * LIGHTFRAME — Redirections appliquées aux adresses publiques qui répondent 404.
 */
import type { RequestEvent } from '@sveltejs/kit';
import { waitUntil } from 'cloudflare:workers';
import { getServerD1, getServerDb } from '#lib/db/server.js';
import type { D1Like } from '#lib/db/d1-adapter.js';
import {
	findRedirect,
	isReserved,
	normalizePath,
	pageUrlPath,
	publicArtworkPath,
	publicPostPath,
	recordNotFound,
	recordRedirectHit,
	shouldLogNotFound
} from '#lib/db/redirects.js';
import { LIVE_POST } from '#lib/server/blog.js';
import { sitePublishedArtworks } from '#lib/server/extensions.js';
import { resolvePrimarySite } from '#lib/server/site-loader.js';
import type { Site } from '#lib/types/index.js';
import type { SitePage } from '#lib/utils/redirect-issues.js';

/**
 * Adresses en ligne du site (pages publiées, articles visibles, œuvres), avec leur titre :
 * destinations proposées pour une redirection, et pages qu'une redirection ne peut pas masquer.
 */
export async function siteLivePages(d1: D1Like, site: Pick<Site, 'id' | 'extensions'>): Promise<SitePage[]> {
	const db = getServerDb();
	const [pages, artworks, posts] = await Promise.all([
		db.getPages(site.id),
		sitePublishedArtworks(db, site),
		d1
			.prepare(`SELECT slug, title, status FROM posts WHERE site_id = ? AND ${LIVE_POST}`)
			.bind(site.id)
			.all<{ slug: string; title: string; status: string }>()
			.then(({ results }) => results ?? [])
	]);
	const live = new Map<string, string>();
	for (const page of pages) {
		const path = page.status === 'published' ? pageUrlPath(page) : null;
		if (path && !live.has(path)) live.set(path, page.title);
	}
	for (const post of posts) {
		const path = publicPostPath(post);
		if (path && !live.has(path)) live.set(path, post.title);
	}
	for (const artwork of artworks) {
		const path = publicArtworkPath(artwork);
		if (path && !live.has(path)) live.set(path, artwork.title);
	}
	return [...live]
		.map(([path, label]) => ({ path, label }))
		.sort((a, b) => (a.path === '/' ? -1 : b.path === '/' ? 1 : a.path.localeCompare(b.path)));
}

/** Page du site d'où vient le lien cassé, ou seulement le domaine pour un site tiers. */
function referrerLabel(event: RequestEvent): string | null {
	const raw = event.request.headers.get('referer');
	if (!raw) return null;
	try {
		const referrer = new URL(raw);
		if (referrer.host === event.url.host) return referrer.pathname.slice(0, 300);
		return referrer.hostname.slice(0, 200);
	} catch {
		return null;
	}
}

function defer(task: Promise<unknown>): void {
	waitUntil(task.catch(() => undefined));
}

/** Réponse de redirection si l'adresse en a une ; sinon l'adresse est notée comme introuvable. */
export async function redirectNotFound(event: RequestEvent): Promise<Response | null> {
	if (event.request.method !== 'GET' && event.request.method !== 'HEAD') return null;
	const db = getServerD1();
	if (!db) return null;

	let path: string;
	try {
		path = normalizePath(event.url.pathname);
	} catch {
		return null;
	}
	if (isReserved(path)) return null;

	const site = await resolvePrimarySite();
	if (!site) return null;

	const match = await findRedirect(db, site.id, path);
	if (!match) {
		if (shouldLogNotFound(path)) {
			defer(recordNotFound(db, site.id, path, referrerLabel(event)));
		}
		return null;
	}

	defer(recordRedirectHit(db, match.id));
	const keepsQuery = match.to_path.startsWith('/') && !match.to_path.includes('?') && event.url.search;
	return new Response(null, {
		status: match.status_code,
		headers: {
			Location: keepsQuery ? `${match.to_path}${event.url.search}` : match.to_path,
			// Une 301 sans durée reste en cache dans le navigateur : la supprimer n'aurait plus d'effet.
			'Cache-Control': match.status_code === 301 ? 'public, max-age=3600' : 'no-store'
		}
	});
}
