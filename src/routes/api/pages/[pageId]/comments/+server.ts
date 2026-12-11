/**
 * LIGHTFRAME - Commentaires d'une page
 * GET  /api/pages/:pageId/comments → fils de la page (ouverts d'abord) + membres mentionnables (pour l'équipe)
 * POST /api/pages/:pageId/comments → nouvelle remarque ({ body, block_id?, author_name? }) ou réponse ({ body, thread_id, author_name? })
 *
 * Accessible aux membres du site (édition + commentaires + @mentions) ET aux relecteurs externes
 * disposant d'un lien d'aperçu signé valide (commentaires seuls, sans édition ni résolution).
 */

import { error, json, type RequestEvent } from '@sveltejs/kit';
import * as z from 'zod';
import type { RequestHandler } from './$types';
import type { D1Like } from '#lib/db/d1-adapter.js';
import { getServerD1, getServerDb } from '#lib/db/server.js';
import { requirePageAccess } from '#lib/server/site-access.js';
import { listSiteMembers, type SiteMember } from '#lib/server/site-members.js';
import { findBlock } from '#lib/server/v1/blocks.js';
import { addComment, listThreadParticipantIds, listThreads } from '#lib/server/page-comments.js';
import { commentsChanged, throwCommentRefusal } from '#lib/server/page-comments-http.js';
import { isEmailConfigured, sendPageCommentEmail } from '#lib/server/email.js';
import { getEnvBinding, runInBackground } from '#lib/server/platform.js';
import { PREVIEW_COOKIE, PREVIEW_TOKEN_PARAM, previewLinkAccessUntil } from '#lib/server/preview.js';
import { resolveCommentRecipients, toMentionableMembers } from '#lib/utils/comment-mentions.js';
import type { Page, Site } from '#lib/types/index.js';
import { m } from '#lib/paraglide/messages.js';

const newComment = z.object({
  body: z.string(),
  block_id: z.string().min(1).max(200).nullish(),
  thread_id: z.string().min(1).max(64).nullish(),
  author_name: z.string().trim().min(1).max(80).nullish()
});

type CommentAccess =
  | { mode: 'member'; userId: string; page: Page; site: Site }
  | { mode: 'reviewer'; userId: null; page: Page; site: Site };

async function resolveCommentAccess(event: Pick<RequestEvent, 'locals' | 'cookies' | 'request' | 'url'>, pageId: string): Promise<CommentAccess> {
  if (event.locals.user) {
    const access = await requirePageAccess({ locals: event.locals }, pageId, 'author');
    return { mode: 'member', userId: access.userId, page: access.page, site: access.site };
  }

  const headerToken = event.request.headers.get('x-lf-preview-token')?.trim() || null;
  const queryToken = event.url.searchParams.get(PREVIEW_TOKEN_PARAM)?.trim() || null;
  const cookieValue = event.cookies.get(PREVIEW_COOKIE)?.trim() || null;
  const token = headerToken || queryToken || (cookieValue && cookieValue !== 'admin' ? cookieValue : null);
  if (!token) throw error(401, m.cmt_unavailable());

  const serverDb = getServerDb();
  const page = await serverDb.getPage(pageId);
  if (!page) throw error(404, m.cmt_unavailable());
  const validUntil = await previewLinkAccessUntil(token, page.site_id);
  if (!validUntil) throw error(401, m.cmt_unavailable());
  const site = await serverDb.getSite(page.site_id);
  if (!site) throw error(404, m.cmt_unavailable());
  return { mode: 'reviewer', userId: null, page, site };
}

async function loadMembers(contentDb: D1Like, site: Site): Promise<SiteMember[]> {
  const authDb = getEnvBinding<D1Like>('AUTH_DB') ?? contentDb;
  try {
    return await listSiteMembers({ content: contentDb, auth: authDb }, site);
  } catch {
    return [];
  }
}

function editorThreadUrl(origin: string, siteId: string, pageId: string, threadId: string): string {
  const query = new URLSearchParams({ page: pageId, thread: threadId }).toString();
  return `${origin}/app/sites/${encodeURIComponent(siteId)}/editor?${query}`;
}

async function notifyCommentRecipients(options: {
  db: D1Like;
  site: Site;
  page: Page;
  threadId: string;
  isReply: boolean;
  isReviewer: boolean;
  authorId: string | null;
  authorName: string;
  body: string;
  origin: string;
}): Promise<void> {
  if (!(await isEmailConfigured())) return;
  const members = await loadMembers(options.db, options.site);
  if (members.length === 0) return;

  const participantIds = options.isReply ? await listThreadParticipantIds(options.db, options.page.id, options.threadId) : [];
  const plan = resolveCommentRecipients({
    body: options.body,
    members,
    authorId: options.authorId,
    participantIds,
    fallbackOwnerId: options.isReviewer ? options.site.user_id : null
  });

  const threadUrl = editorThreadUrl(options.origin, options.site.id, options.page.id, options.threadId);
  const sends: Promise<void>[] = [];

  for (const recipient of plan.mentioned) {
    sends.push(
      sendPageCommentEmail({
        to: recipient.email,
        siteName: options.site.name,
        pageTitle: options.page.title,
        authorName: options.authorName,
        body: options.body,
        threadUrl,
        kind: 'mention'
      }).catch((err: unknown) => console.error('[comments] mention email failed', err))
    );
  }

  const secondaryKind = options.isReviewer && !options.isReply ? 'review' : 'reply';
  for (const recipient of plan.participants) {
    sends.push(
      sendPageCommentEmail({
        to: recipient.email,
        siteName: options.site.name,
        pageTitle: options.page.title,
        authorName: options.authorName,
        body: options.body,
        threadUrl,
        kind: secondaryKind
      }).catch((err: unknown) => console.error('[comments] reply email failed', err))
    );
  }

  await Promise.allSettled(sends);
}

export const GET: RequestHandler = async (event) => {
  const access = await resolveCommentAccess(event, event.params.pageId);
  const db = getServerD1();
  if (!db) throw error(503, m.common_no_db());
  const threads = await listThreads(db, access.page.id);
  const members = access.mode === 'member' ? toMentionableMembers(await loadMembers(db, access.site)) : undefined;
  return json(
    members ? { threads, mode: access.mode, members } : { threads, mode: access.mode },
    { headers: { 'cache-control': 'private, no-store' } }
  );
};

export const POST: RequestHandler = async (event) => {
  const access = await resolveCommentAccess(event, event.params.pageId);
  const db = getServerD1();
  if (!db) throw error(503, m.common_no_db());
  const parsed = newComment.safeParse(await event.request.json().catch(() => null));
  if (!parsed.success) throw error(400, m.cmt_err_failed());
  // Une remarque vise un bloc du brouillon ; une réponse suit son fil, quel que soit le bloc.
  if (!parsed.data.thread_id && parsed.data.block_id && !findBlock(access.page.content?.blocks ?? [], parsed.data.block_id)) {
    throw error(400, m.cmt_block_gone());
  }

  let authorName: string;
  if (access.mode === 'reviewer') {
    const provided = parsed.data.author_name?.trim() ?? '';
    if (!provided) throw error(400, m.cmt_err_name_required());
    authorName = provided;
  } else {
    const user = (event.locals as { user?: { name?: string | null; email?: string | null } }).user;
    authorName = user?.name?.trim() || user?.email || access.userId;
  }

  try {
    const created = await addComment(db, {
      siteId: access.page.site_id,
      pageId: access.page.id,
      blockId: parsed.data.block_id,
      threadId: parsed.data.thread_id,
      body: parsed.data.body,
      authorId: access.userId,
      authorName,
      authorKind: access.mode === 'reviewer' ? 'reviewer' : 'member'
    });
    await commentsChanged(access.page.id);
    runInBackground(
      notifyCommentRecipients({
        db,
        site: access.site,
        page: access.page,
        threadId: created.threadId,
        isReply: Boolean(parsed.data.thread_id),
        isReviewer: access.mode === 'reviewer',
        authorId: access.userId,
        authorName,
        body: parsed.data.body.trim(),
        origin: event.url.origin
      })
    );
    return json({ id: created.id, thread_id: created.threadId }, { status: 201 });
  } catch (err) {
    throwCommentRefusal(err);
  }
};
