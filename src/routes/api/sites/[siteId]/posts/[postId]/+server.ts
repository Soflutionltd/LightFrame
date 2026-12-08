/**
 * LIGHTFRAME - Post API
 * GET/PUT/DELETE /api/sites/:siteId/posts/:postId
 */

import { requestTranslation } from '#lib/server/content-i18n/context.js';
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerD1, getServerDb, hasD1 } from '#lib/db/server.js';
import { PostConflictError, assertRevision, saveDraft } from '#lib/server/post-drafts.js';
import { pickDraft } from '#lib/utils/post-draft.js';
import type { CreatePostPayload, Post } from '#lib/types/content.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { notifyIndexNow } from '#lib/server/indexnow.js';
import { publicPostPath } from '#lib/db/redirects.js';
import { BLOG_PATH } from '#lib/utils/blog.js';
import { requestRichDoc } from '#lib/server/post-body.js';
import { isScheduled, parsePostDate } from '#lib/utils/publish-date.js';
import { m } from '#lib/paraglide/messages.js';
import { checkpointBefore } from '#lib/server/backup/before-change.js';

export const GET: RequestHandler = async ({ params, locals }) => {
  await requireSiteAccess({ locals }, params.siteId, 'author');
  const post = await getServerDb().getPost(params.postId);
  if (!post || post.site_id !== params.siteId) throw error(404, 'Article introuvable');
  return Response.json(post);
};

export const PUT: RequestHandler = async ({ params, request, locals, url }) => {
  const d1 = getServerD1();
  if (!d1) throw error(503, 'Backend D1 requis.');

  const body = (await request.json()) as Partial<CreatePostPayload> & { revision?: unknown };
  const db = getServerDb();
  const existing = await db.getPost(params.postId);
  // Mettre en ligne, retirer du site ou changer la date d'un article en ligne revient à publier.
  // Modifier le texte d'un article en ligne ne touche que son brouillon : le rôle d'auteur suffit.
  const live = existing?.status === 'published';
  const publishes = body.status === 'published' ? !live : live && (body.status === 'draft' || body.published_at !== undefined);
  await requireSiteAccess({ locals }, params.siteId, publishes ? 'editor' : 'author');
  if (!existing || existing.site_id !== params.siteId) throw error(404, 'Article introuvable');
  const revision = typeof body.revision === 'number' && Number.isInteger(body.revision) ? body.revision : undefined;

  let publishedAt: string | null | undefined;
  // Champ vidé : la date redevient celle de la mise en ligne.
  if (body.published_at === null || body.published_at === '') {
    publishedAt = null;
  } else if (body.published_at !== undefined) {
    const parsed = parsePostDate(body.published_at);
    if ('error' in parsed) throw error(400, parsed.error === 'too_far' ? m.sched_err_too_far() : m.sched_err_invalid());
    publishedAt = parsed.at;
  }
  const fields = { ...body, content_doc: requestRichDoc(body) };

  try {
    assertRevision(existing, revision);
    let post: Post;
    if (live && body.status !== 'draft') {
      // Article en ligne : la date s'applique tout de suite, le texte va dans le brouillon.
      if (publishedAt !== undefined) {
        await db.updatePost(params.postId, { published_at: publishedAt });
        post = await saveDraft(d1, (await db.getPost(params.postId)) ?? existing, pickDraft(fields));
      } else {
        // Révision contrôlée dans l'écriture même : deux enregistrements simultanés ne s'écrasent pas.
        post = await saveDraft(d1, existing, pickDraft(fields), revision);
      }
    } else {
      // Article hors ligne, ou retiré du site : écrit directement, brouillon compris.
      await db.updatePost(params.postId, { ...fields, published_at: publishedAt });
      if (existing.draft) await d1.prepare('UPDATE posts SET draft = NULL WHERE id = ?1').bind(params.postId).run();
      post = (await db.getPost(params.postId)) ?? existing;
    }
    if (publishes) {
      // Traduit par la tâche horaire une fois la saisie finie.
      await requestTranslation([{ siteId: params.siteId, type: 'post', id: post.id }], { now: false });
      // Un article programmé n'est signalé aux moteurs qu'à sa parution (tâche des publications programmées).
      if (!isScheduled(post.published_at)) {
        notifyIndexNow(params.siteId, url.origin, [publicPostPath(existing), publicPostPath(post), BLOG_PATH]);
      }
    }
    return Response.json(post);
  } catch (err) {
    if (err instanceof PostConflictError) return Response.json({ message: m.post_conflict(), post: err.current }, { status: 409 });
    throw err;
  }
};

export const DELETE: RequestHandler = async ({ params, locals, url }) => {
  const { userId } = await requireSiteAccess({ locals }, params.siteId, 'editor');
  if (!hasD1()) throw error(503, 'Backend D1 requis.');

  const db = getServerDb();
  const existing = await db.getPost(params.postId);
  if (!existing || existing.site_id !== params.siteId) throw error(404, 'Article introuvable');
  await checkpointBefore(params.siteId, 'delete', userId);

  await db.deletePost(params.postId);
  if (existing.status === 'published') {
    notifyIndexNow(params.siteId, url.origin, [publicPostPath(existing), BLOG_PATH]);
  }
  return Response.json({ ok: true });
};
