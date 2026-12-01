/**
 * LIGHTFRAME - Posts API
 * GET  /api/sites/:siteId/posts
 * POST /api/sites/:siteId/posts
 */

import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import type { CreatePostPayload } from '#lib/supabase/posts.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { notifyIndexNow } from '#lib/server/indexnow.js';
import { publicPostPath } from '#lib/db/redirects.js';
import { BLOG_PATH } from '#lib/utils/blog.js';
import { requestRichDoc } from '#lib/server/post-body.js';

export const GET: RequestHandler = async ({ params, locals }) => {
  await requireSiteAccess({ locals }, params.siteId, 'author');
  const db = getServerDb();
  const posts = await db.getPosts(params.siteId);
  return Response.json({ posts, source: hasD1() ? 'd1' : 'supabase' });
};

export const POST: RequestHandler = async ({ params, request, locals, url }) => {
  if (!hasD1()) throw error(503, 'Backend D1 requis.');

  const body = (await request.json()) as Partial<CreatePostPayload>;
  await requireSiteAccess(
    { locals },
    params.siteId,
    body.status === 'published' ? 'editor' : 'author'
  );
  if (!body.title || body.slug === undefined) throw error(400, 'title et slug requis');

  const db = getServerDb();
  const post = await db.createPost({
    site_id: params.siteId,
    title: body.title,
    slug: body.slug,
    content: body.content,
    content_doc: requestRichDoc(body),
    excerpt: body.excerpt,
    featured_image: body.featured_image,
    category: body.category,
    tags: body.tags,
    status: body.status ?? 'draft'
  });
  if (post.status === 'published') notifyIndexNow(params.siteId, url.origin, [publicPostPath(post), BLOG_PATH]);
  return Response.json(post);
};
