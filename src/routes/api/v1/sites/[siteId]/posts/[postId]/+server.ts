import { requestTranslation } from '#lib/server/content-i18n/context.js';
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import { isScheduled, parsePostDate } from '#lib/utils/publish-date.js';
import { getServerDb } from '#lib/db/server.js';
import { assertSiteAccess, requireApiKey } from '#lib/server/v1/auth.js';
import { previewUrl } from '#lib/server/cms/pages.js';
import { notifyIndexNow } from '#lib/server/indexnow.js';
import { publicPostPath } from '#lib/db/redirects.js';
import { BLOG_PATH } from '#lib/utils/blog.js';

const patchSchema = z.object({
  title: z.string().optional(),
  slug: z.string().optional(),
  content: z.string().optional(),
  excerpt: z.string().optional(),
  featured_image: z.string().optional(),
  category: z.string().optional(),
  tags: z.array(z.string()).optional(),
  status: z.enum(['draft', 'published']).optional(),
  /** Date de publication (ISO) ; future, elle programme l'article. */
  published_at: z
    .string()
    .optional()
    .transform((value, ctx) => {
      if (value === undefined) return undefined;
      const parsed = parsePostDate(value);
      if ('at' in parsed) return parsed.at;
      ctx.addIssue({ code: 'custom', message: `published_at: ${parsed.error}` });
      return z.NEVER;
    })
});

export const GET: RequestHandler = async ({ params, request }) => {
  const auth = await requireApiKey(request, 'posts:read');
  assertSiteAccess(auth, params.siteId);
  const db = getServerDb();
  const post = await db.getPost(params.postId);
  if (!post || post.site_id !== params.siteId) throw error(404, 'Post not found');
  const site = await db.getSite(params.siteId);
  if (!site || site.user_id !== auth.userId) throw error(404, 'Post not found');
  return Response.json({ post });
};

export const PATCH: RequestHandler = async ({ params, request, url }) => {
  const auth = await requireApiKey(request, 'posts:write');
  assertSiteAccess(auth, params.siteId);
  const db = getServerDb();
  const existing = await db.getPost(params.postId);
  if (!existing || existing.site_id !== params.siteId) throw error(404, 'Post not found');
  const site = await db.getSite(params.siteId);
  if (!site || site.user_id !== auth.userId) throw error(404, 'Post not found');
  const body = patchSchema.parse(await request.json());
  const post = await db.updatePost(params.postId, body);
  if (existing.status === 'published' || post.status === 'published') {
    // Comme dans l'éditeur : traduit une fois les modifications calmées, par la tâche horaire.
    await requestTranslation([{ siteId: params.siteId, type: 'post', id: post.id }], { now: false });
    if (!isScheduled(post.published_at)) notifyIndexNow(params.siteId, url.origin, [publicPostPath(existing), publicPostPath(post), BLOG_PATH]);
  }
  return Response.json({
    post,
    preview_url: previewUrl(site.slug, `/blog/${post.slug}`, url.origin)
  });
};

export const DELETE: RequestHandler = async ({ params, request, url }) => {
  const auth = await requireApiKey(request, 'posts:write');
  assertSiteAccess(auth, params.siteId);
  const db = getServerDb();
  const existing = await db.getPost(params.postId);
  if (!existing || existing.site_id !== params.siteId) throw error(404, 'Post not found');
  const site = await db.getSite(params.siteId);
  if (!site || site.user_id !== auth.userId) throw error(404, 'Post not found');
  await db.deletePost(params.postId);
  if (existing.status === 'published') {
    notifyIndexNow(params.siteId, url.origin, [publicPostPath(existing), BLOG_PATH]);
  }
  return Response.json({ ok: true });
};
