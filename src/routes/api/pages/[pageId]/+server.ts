/**
 * LIGHTFRAME - API page
 * GET    /api/pages/:pageId   → brouillon courant (avec sa révision)
 * PUT    /api/pages/:pageId   → met à jour le brouillon (titre/slug/contenu/seo/page parente)
 *                               `expected_revision` : refus 409 si le brouillon a changé depuis ;
 *                               `save_version` : garde aussi le brouillon dans l'historique ;
 *                               `overwrite` : après un refus 409, écrit quand même, le brouillon
 *                               remplacé restant dans l'historique.
 * DELETE /api/pages/:pageId   → supprime la page
 *
 * Pour publier / revert : POST .../publish et .../revert
 */

import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import { RevisionConflictError } from '#lib/db/types.js';
import type { UpdatePagePayload } from '#lib/types/page.js';
import { keepReplacedDraft, updatePageDraft, previewUrl, saveDraftVersion } from '#lib/server/cms/pages.js';
import { flushRoom } from '#lib/server/collab/rooms.js';
import { requirePageAccess } from '#lib/server/site-access.js';
import { throwPageTreeRefusal } from '#lib/server/page-tree-http.js';
import { m } from '#lib/paraglide/messages.js';
import { checkpointBefore } from '#lib/server/backup/before-change.js';

const putSchema = z.object({
  title: z.string().optional(),
  slug: z.string().optional(),
  content: z.object({ blocks: z.array(z.record(z.string(), z.unknown())) }).optional(),
  seo: z.record(z.string(), z.unknown()).optional(),
  is_homepage: z.boolean().optional(),
  parent_id: z.string().nullable().optional(),
  expected_revision: z.number().int().min(0).optional(),
  save_version: z.boolean().optional(),
  overwrite: z.boolean().optional()
});

export const GET: RequestHandler = async ({ params, locals, url }) => {
  const { page } = await requirePageAccess({ locals }, params.pageId, 'author');
  // `?flush=1` : avec ce qu'un éditeur ouvert n'a pas encore enregistré (barre de l'aperçu, avant d'annuler).
  if (url.searchParams.get('flush') === '1' && (await flushRoom(params.pageId))) {
    const fresh = await getServerDb().getPage(params.pageId);
    if (fresh) return json({ page: fresh }, { headers: { 'cache-control': 'private, no-store' } });
  }
  return json({ page }, { headers: { 'cache-control': 'private, no-store' } });
};

export const PUT: RequestHandler = async ({ params, request, locals, url }) => {
  const { site, userId } = await requirePageAccess({ locals }, params.pageId, 'author');
  if (!hasD1()) throw error(503, 'Backend inscriptible requis (D1). Lancez via wrangler/Cloudflare.');

  const parsed = putSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw error(400, m.ed_err_invalid_draft());
  const body = parsed.data;
  const payload: UpdatePagePayload = {};
  if (body.title !== undefined) payload.title = body.title;
  if (body.slug !== undefined) payload.slug = body.slug;
  if (body.content !== undefined) payload.content = body.content as unknown as UpdatePagePayload['content'];
  if (body.seo !== undefined) payload.seo = body.seo;
  if (body.is_homepage !== undefined) payload.is_homepage = body.is_homepage;
  if (body.parent_id !== undefined) payload.parent_id = body.parent_id;
  // status intentionnel ignoré ici — utiliser /publish

  try {
    if (body.overwrite) await keepReplacedDraft(params.pageId);
    const updated = await updatePageDraft(params.pageId, payload, {
      expectedRevision: body.overwrite ? undefined : body.expected_revision,
      editorId: userId
    });
    const version = body.save_version ? await saveDraftVersion(params.pageId, userId) : null;
    const preview_url = previewUrl(site.slug, updated.slug, url.origin);
    return json({ page: updated, preview_url, version_id: version?.id ?? null });
  } catch (err) {
    if (err instanceof RevisionConflictError) {
      return json(
        { code: 'REVISION_CONFLICT', message: m.ed_err_conflict(), page: err.current },
        { status: 409 }
      );
    }
    throwPageTreeRefusal(err);
  }
};

export const POST: RequestHandler = async ({ params, locals }) => {
  await requirePageAccess({ locals }, params.pageId, 'author');
  if (!hasD1()) throw error(503, 'Backend inscriptible requis (D1).');

  const db = getServerDb();
  const copy = await db.duplicatePage(params.pageId);
  return Response.json(copy);
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
  const { site, userId } = await requirePageAccess({ locals }, params.pageId, 'editor');
  if (!hasD1()) throw error(503, 'Backend inscriptible requis (D1).');

  // La page part avec ses versions : un point de restauration la garde.
  await checkpointBefore(site.id, 'delete', userId);
  const db = getServerDb();
  await db.deletePage(params.pageId).catch(throwPageTreeRefusal);
  return Response.json({ ok: true });
};
