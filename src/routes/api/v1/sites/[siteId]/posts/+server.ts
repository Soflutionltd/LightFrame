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

const createSchema = z.object({
  title: z.string().min(1),
  slug: z.string().min(1),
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
  const site = await db.getSite(params.siteId);
  if (!site || site.user_id !== auth.userId) throw error(404, 'Site not found');
  return Response.json({ posts: await db.getPosts(params.siteId) });
};

export const POST: RequestHandler = async ({ params, request, url }) => {
  const auth = await requireApiKey(request, 'posts:write');
  assertSiteAccess(auth, params.siteId);
  const db = getServerDb();
  const site = await db.getSite(params.siteId);
  if (!site || site.user_id !== auth.userId) throw error(404, 'Site not found');
  const body = createSchema.parse(await request.json());
  const post = await db.createPost({ site_id: params.siteId, ...body });
  if (post.status === 'published' && !isScheduled(post.published_at)) notifyIndexNow(params.siteId, url.origin, [publicPostPath(post), BLOG_PATH]);
  return Response.json(
    {
      post,
      preview_url: previewUrl(site.slug, `/blog/${post.slug}`, url.origin)
    },
    { status: 201 }
  );
};
