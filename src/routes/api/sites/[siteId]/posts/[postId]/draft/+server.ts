/**
 * LIGHTFRAME - Brouillon et versions d'un article
 * GET  /api/sites/:siteId/posts/:postId/draft                → versions gardées
 * POST /api/sites/:siteId/posts/:postId/draft { action, revision?, versionId? }
 *      action = publish (le brouillon devient l'article en ligne), discard, restore
 */
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerD1, getServerDb } from '#lib/db/server.js';
import { publicPostPath } from '#lib/db/redirects.js';
import { requestTranslation } from '#lib/server/content-i18n/context.js';
import { editorNames } from '#lib/server/cms/editors.js';
import { notifyIndexNow } from '#lib/server/indexnow.js';
import { PostConflictError, discardDraft, listPostVersions, publishDraft, restorePostVersion } from '#lib/server/post-drafts.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { BLOG_PATH } from '#lib/utils/blog.js';
import { isScheduled } from '#lib/utils/publish-date.js';
import { m } from '#lib/paraglide/messages.js';

async function postOf(siteId: string, postId: string) {
	const post = await getServerDb().getPost(postId);
	if (!post || post.site_id !== siteId) throw error(404, 'Article introuvable');
	return post;
}

export const GET: RequestHandler = async ({ params, locals }) => {
	await requireSiteAccess({ locals }, params.siteId, 'author');
	const db = getServerD1();
	if (!db) throw error(503, m.common_db_unavailable());
	await postOf(params.siteId, params.postId);
	const versions = await listPostVersions(db, params.postId);
	const names = await editorNames(versions.flatMap((version) => (version.createdBy ? [version.createdBy] : [])));
	return Response.json(
		{ versions: versions.map((version) => ({ ...version, author: version.createdBy ? (names.get(version.createdBy)?.name ?? '') : '' })) },
		{ headers: { 'cache-control': 'private, no-store' } }
	);
};

export const POST: RequestHandler = async ({ params, locals, request, url }) => {
	const { userId } = await requireSiteAccess({ locals }, params.siteId, 'editor');
	const db = getServerD1();
	if (!db) throw error(503, m.common_db_unavailable());
	const body = (await request.json().catch(() => null)) as { action?: unknown; revision?: unknown; versionId?: unknown } | null;
	const revision = typeof body?.revision === 'number' && Number.isInteger(body.revision) ? body.revision : undefined;
	const existing = await postOf(params.siteId, params.postId);
	try {
		if (body?.action === 'publish') {
			if (existing.status !== 'published') throw error(400, m.common_invalid_request());
			const post = await publishDraft(db, existing, userId, revision);
			await requestTranslation([{ siteId: params.siteId, type: 'post', id: post.id }], { now: true });
			if (!isScheduled(post.published_at)) notifyIndexNow(params.siteId, url.origin, [publicPostPath(existing), publicPostPath(post), BLOG_PATH]);
			return Response.json(post);
		}
		if (body?.action === 'discard') return Response.json(await discardDraft(db, existing, revision));
		if (body?.action === 'restore' && typeof body.versionId === 'string') {
			const post = await restorePostVersion(db, existing, body.versionId, userId);
			if (!post) throw error(404, m.common_invalid_request());
			return Response.json(post);
		}
		throw error(400, m.common_invalid_request());
	} catch (err) {
		if (err instanceof PostConflictError) return Response.json({ message: m.post_conflict(), post: err.current }, { status: 409 });
		throw err;
	}
};
