/**
 * LIGHTFRAME - Tailles réduites d'un média
 * POST /api/sites/:siteId/media/:mediaId/variants → enregistre les dimensions de l'image et ses
 * tailles réduites (multipart : `width`, `height`, `variant_<largeur>`), à la place des précédentes.
 */

import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerStorage, hasR2 } from '#lib/db/server.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { readVariantsForm } from '#lib/server/media-variants.js';
import { m } from '#lib/paraglide/messages.js';

export const POST: RequestHandler = async ({ params, request, locals }) => {
  await requireSiteAccess({ locals }, params.siteId, 'author');
  if (!hasR2()) throw error(503, m.media_err_storage());

  const input = readVariantsForm(await request.formData());
  if (!input) throw error(400, m.media_err_variants());

  const record = await getServerStorage().setVariants(params.siteId, params.mediaId, input);
  if (!record) throw error(404, m.media_err_not_found());
  return Response.json(record);
};
