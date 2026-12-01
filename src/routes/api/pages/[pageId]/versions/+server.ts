/**
 * LIGHTFRAME - Versions d'une page
 * GET  /api/pages/:pageId/versions  → liste, avec le nom de chaque auteur
 * POST /api/pages/:pageId/versions  → garde une version :
 *        { kind: 'save' }               le brouillon tel qu'il est enregistré
 *        { kind: 'recovery', content }  un contenu que son auteur est sur le point de perdre
 */

import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import { listPageVersions, saveDraftVersion } from '#lib/server/cms/pages.js';
import { requirePageAccess } from '#lib/server/site-access.js';
import type { PageContent } from '#lib/types/page.js';
import { m } from '#lib/paraglide/messages.js';

const postSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('save') }),
  z.object({
    kind: z.literal('recovery'),
    content: z.object({ blocks: z.array(z.record(z.string(), z.unknown())) })
  })
]);

export const GET: RequestHandler = async ({ params, locals }) => {
  await requirePageAccess({ locals }, params.pageId, 'author');
  if (!hasD1()) throw error(503, 'Backend D1 requis.');

  const versions = await listPageVersions(params.pageId);
  return Response.json({ versions });
};

export const POST: RequestHandler = async ({ params, request, locals }) => {
  const { userId } = await requirePageAccess({ locals }, params.pageId, 'author');
  if (!hasD1()) throw error(503, 'Backend D1 requis.');

  const parsed = postSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw error(400, m.ed_err_invalid_draft());

  const version =
    parsed.data.kind === 'save'
      ? await saveDraftVersion(params.pageId, userId)
      : await getServerDb().savePageVersion(params.pageId, {
          createdBy: userId,
          kind: 'recovery',
          content: parsed.data.content as unknown as PageContent
        });
  return json({ version_id: version?.id ?? null });
};
