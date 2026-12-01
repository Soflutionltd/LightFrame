/**
 * LIGHTFRAME - Un fil de commentaires
 * PATCH  /api/pages/:pageId/comments/:threadId → régler ou rouvrir ({ resolved })
 * DELETE /api/pages/:pageId/comments/:threadId → effacer le fil et ses réponses (éditeur ou plus)
 */

import { error, json } from '@sveltejs/kit';
import * as z from 'zod';
import type { RequestHandler } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { requirePageAccess } from '#lib/server/site-access.js';
import { deleteThread, setThreadResolved } from '#lib/server/page-comments.js';
import { commentsChanged } from '#lib/server/page-comments-http.js';
import { m } from '#lib/paraglide/messages.js';

export const PATCH: RequestHandler = async ({ params, locals, request }) => {
  const { userId } = await requirePageAccess({ locals }, params.pageId, 'author');
  const db = getServerD1();
  if (!db) throw error(503, m.common_no_db());
  const parsed = z.object({ resolved: z.boolean() }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw error(400, m.cmt_err_failed());

  // Déjà dans l'état demandé (réglé par quelqu'un d'autre entre-temps) : rien à faire, pas une erreur.
  const changed = await setThreadResolved(db, params.pageId, params.threadId, parsed.data.resolved, userId);
  if (changed) await commentsChanged(params.pageId);
  return json({ ok: true, changed });
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
  await requirePageAccess({ locals }, params.pageId, 'editor');
  const db = getServerD1();
  if (!db) throw error(503, m.common_no_db());
  if (!(await deleteThread(db, params.pageId, params.threadId))) throw error(404, m.cmt_err_unknown_thread());
  await commentsChanged(params.pageId);
  return json({ ok: true });
};
