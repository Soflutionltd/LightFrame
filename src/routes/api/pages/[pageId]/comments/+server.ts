/**
 * LIGHTFRAME - Commentaires d'une page
 * GET  /api/pages/:pageId/comments → fils de la page (ouverts d'abord)
 * POST /api/pages/:pageId/comments → nouvelle remarque ({ body, block_id? }) ou réponse ({ body, thread_id })
 */

import { error, json } from '@sveltejs/kit';
import * as z from 'zod';
import type { RequestHandler } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { requirePageAccess } from '#lib/server/site-access.js';
import { findBlock } from '#lib/server/v1/blocks.js';
import { addComment, listThreads } from '#lib/server/page-comments.js';
import { commentsChanged, throwCommentRefusal } from '#lib/server/page-comments-http.js';
import { m } from '#lib/paraglide/messages.js';

const newComment = z.object({
  body: z.string(),
  block_id: z.string().min(1).max(200).nullish(),
  thread_id: z.string().min(1).max(64).nullish()
});

export const GET: RequestHandler = async ({ params, locals }) => {
  await requirePageAccess({ locals }, params.pageId, 'author');
  const db = getServerD1();
  if (!db) throw error(503, m.common_no_db());
  return json({ threads: await listThreads(db, params.pageId) }, { headers: { 'cache-control': 'private, no-store' } });
};

export const POST: RequestHandler = async ({ params, locals, request }) => {
  const { userId, page } = await requirePageAccess({ locals }, params.pageId, 'author');
  const db = getServerD1();
  if (!db) throw error(503, m.common_no_db());
  const parsed = newComment.safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw error(400, m.cmt_err_failed());
  // Une remarque vise un bloc du brouillon ; une réponse suit son fil, quel que soit le bloc.
  if (!parsed.data.thread_id && parsed.data.block_id && !findBlock(page.content?.blocks ?? [], parsed.data.block_id)) {
    throw error(400, m.cmt_block_gone());
  }

  const user = (locals as { user?: { name?: string | null; email?: string | null } }).user;
  try {
    const created = await addComment(db, {
      siteId: page.site_id,
      pageId: page.id,
      blockId: parsed.data.block_id,
      threadId: parsed.data.thread_id,
      body: parsed.data.body,
      authorId: userId,
      authorName: user?.name?.trim() || user?.email || userId,
      authorKind: 'member'
    });
    await commentsChanged(page.id);
    return json({ id: created.id, thread_id: created.threadId }, { status: 201 });
  } catch (err) {
    throwCommentRefusal(err);
  }
};
