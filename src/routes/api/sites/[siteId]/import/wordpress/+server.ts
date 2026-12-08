/**
 * LIGHTFRAME - Import WordPress, par lots (le navigateur lit l'export et envoie le résultat).
 * POST /api/sites/:siteId/import/wordpress { kind: 'media' | 'post' | 'page', items: [...] }
 *
 * Un contenu dont l'adresse existe déjà sur le site est sauté (import relancé sans doublon).
 * L'ancienne adresse WordPress redirige vers la nouvelle (301).
 */
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerD1, getServerDb, getServerStorage, hasR2 } from '#lib/db/server.js';
import { normalizePath, saveRedirect } from '#lib/db/redirects.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { cleanRichDoc, richDocToPlain } from '#lib/utils/rich-text.js';
import { COMMENT_LIMITS } from '#lib/utils/comments.js';
import { m } from '#lib/paraglide/messages.js';
import type { Block } from '#lib/types/index.js';
import { checkpointBefore } from '#lib/server/backup/before-change.js';

const MAX_ITEMS = { media: 4, post: 3, page: 10 } as const;
const MAX_MEDIA_BYTES = 15 * 1024 * 1024;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

type Item = Record<string, unknown>;
const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const isoDate = (value: unknown) => (typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : null);

/** Adresse publique d'un média distant : http(s), hors réseau local. */
function remoteUrl(value: unknown): URL | null {
	if (typeof value !== 'string' || value.length > 2000) return null;
	try {
		const url = new URL(value);
		if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
		const host = url.hostname.toLowerCase();
		if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return null;
		if (/^(\d+\.){3}\d+$/.test(host) || host.includes(':')) return null;
		return url;
	} catch {
		return null;
	}
}

async function importMedia(siteId: string, item: Item) {
	const wpId = text(item.wpId, 40);
	const url = remoteUrl(item.url);
	if (!url) return { wpId, error: 'url' };
	const res = await fetch(url, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
	if (!res?.ok) return { wpId, error: `http_${res?.status ?? 0}` };
	const length = Number(res.headers.get('content-length') ?? 0);
	if (length > MAX_MEDIA_BYTES) return { wpId, error: 'too_large' };
	const bytes = await res.arrayBuffer();
	if (bytes.byteLength > MAX_MEDIA_BYTES) return { wpId, error: 'too_large' };
	const name = decodeURIComponent(url.pathname.split('/').pop() || 'media').slice(0, 200);
	try {
		const record = await getServerStorage().upload(siteId, new File([bytes], name));
		const alt = text(item.alt, 500);
		const db = getServerD1();
		if (alt && db) await db.prepare('UPDATE media SET alt_text = ?1 WHERE id = ?2 AND site_id = ?3').bind(alt, record.id, siteId).run();
		return { wpId, url: url.href, newUrl: record.url };
	} catch {
		return { wpId, error: 'type' };
	}
}

async function redirectOld(siteId: string, oldPath: unknown, newPath: string) {
	const db = getServerD1();
	if (!db || typeof oldPath !== 'string' || !oldPath.startsWith('/') || oldPath === '/') return;
	const from = normalizePath(oldPath.slice(0, 300));
	if (from === newPath) return;
	await saveRedirect(db, { siteId, from, to: newPath, source: 'auto' }).catch(() => undefined);
}

async function importPost(siteId: string, item: Item) {
	const db = getServerDb();
	const d1 = getServerD1();
	const title = text(item.title, 300) || m.common_untitled();
	const slug = text(item.slug, 120);
	if (!SLUG.test(slug)) return { slug, error: 'slug' };
	const existing = await d1?.prepare('SELECT id FROM posts WHERE site_id = ?1 AND slug = ?2').bind(siteId, slug).first<{ id: string }>();
	if (existing) return { slug, skipped: true };
	let contentDoc;
	try {
		contentDoc = cleanRichDoc(item.contentDoc);
	} catch {
		return { slug, error: 'content' };
	}
	const published = item.status === 'published';
	const tags = (Array.isArray(item.tags) ? item.tags : []).map((tag) => text(tag, 60)).filter(Boolean).slice(0, 30);
	const categories = (Array.isArray(item.categories) ? item.categories : []).map((category) => text(category, 60)).filter(Boolean);
	const post = await db.createPost({
		site_id: siteId,
		title,
		slug,
		content: richDocToPlain(contentDoc),
		content_doc: contentDoc,
		excerpt: text(item.excerpt, 1000),
		featured_image: text(item.featuredImage, 2000),
		// LightFrame range un article dans une catégorie ; les suivantes deviennent des étiquettes.
		category: categories[0] ?? '',
		tags: [...new Set([...tags, ...categories.slice(1)])],
		status: published ? 'published' : 'draft',
		published_at: published ? (isoDate(item.date) ?? undefined) : undefined
	});
	let comments = 0;
	if (d1 && Array.isArray(item.comments)) {
		const ids = new Map<string, string>();
		const list = (item.comments as Item[]).slice(0, 2000).sort((a, b) => String(a.date).localeCompare(String(b.date)));
		// Écritures groupées par 50 : un lot D1 compte pour une requête, quel que soit le nombre de commentaires.
		const statements: unknown[] = [];
		const flush = async () => {
			if (statements.length) await (d1 as unknown as { batch(list: unknown[]): Promise<unknown> }).batch(statements.splice(0));
		};
		for (const comment of list) {
			const content = text(comment.content, COMMENT_LIMITS.content);
			const author = text(comment.author, COMMENT_LIMITS.name) || '—';
			if (!content) continue;
			const id = crypto.randomUUID();
			const status = comment.status === 'approved' ? 'approved' : comment.status === 'spam' ? 'spam' : 'pending';
			const at = isoDate(comment.date) ?? new Date().toISOString();
			const parent = typeof comment.parentWpId === 'string' ? (ids.get(comment.parentWpId) ?? null) : null;
			statements.push(
				d1
					.prepare(
						`INSERT INTO comments (id, site_id, post_id, parent_id, author_name, author_email, content, status, bot_check, lang, ip_hash, created_at, updated_at)
						 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'skipped', '', '', ?9, ?9)`
					)
					.bind(id, siteId, post.id, parent, author, text(comment.email, COMMENT_LIMITS.email).toLowerCase(), content, status, at)
			);
			if (statements.length >= 50) await flush();
			if (typeof comment.wpId === 'string') ids.set(comment.wpId, id);
			comments += 1;
		}
		await flush();
	}
	if (published) await redirectOld(siteId, item.oldPath, `/blog/${slug}`);
	return { slug, id: post.id, comments };
}

async function importPage(siteId: string, item: Item) {
	const db = getServerDb();
	const d1 = getServerD1();
	const title = text(item.title, 300) || m.common_untitled();
	const slug = text(item.slug, 120);
	if (!SLUG.test(slug)) return { slug, error: 'slug' };
	const existing = await d1
		?.prepare('SELECT id FROM pages WHERE site_id = ?1 AND (slug = ?2 OR slug = ?3)')
		.bind(siteId, slug, `/${slug}`)
		.first<{ id: string }>();
	if (existing) return { slug, skipped: true };
	if (!Array.isArray(item.blocks) || JSON.stringify(item.blocks).length > 1_500_000) return { slug, error: 'content' };
	const published = item.status === 'published';
	const page = await db.createPage({
		site_id: siteId,
		title,
		slug,
		content: { blocks: item.blocks as Block[] },
		status: published ? 'published' : 'draft',
		is_homepage: false
	});
	if (published) await redirectOld(siteId, item.oldPath, `/${slug}`);
	return { slug, id: page.id };
}

export const POST: RequestHandler = async ({ params, locals, request }) => {
	const { userId } = await requireSiteAccess({ locals }, params.siteId, 'admin');
	if (!getServerD1()) throw error(503, m.common_db_unavailable());
	const body = (await request.json().catch(() => null)) as { kind?: unknown; items?: unknown } | null;
	const kind = body?.kind;
	if ((kind !== 'media' && kind !== 'post' && kind !== 'page') || !Array.isArray(body?.items)) throw error(400, m.common_invalid_request());
	const items = (body.items as unknown[]).filter((entry): entry is Item => typeof entry === 'object' && entry !== null).slice(0, MAX_ITEMS[kind]);
	if (kind === 'media' && !hasR2()) throw error(503, m.media_err_storage());
	// L'import arrive par lots : le premier prend le point, les suivants le réutilisent.
	await checkpointBefore(params.siteId, 'import', userId);
	const results = [];
	for (const item of items) {
		results.push(kind === 'media' ? await importMedia(params.siteId, item) : kind === 'post' ? await importPost(params.siteId, item) : await importPage(params.siteId, item));
	}
	return Response.json({ results });
};
