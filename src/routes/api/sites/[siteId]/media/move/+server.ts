/**
 * LIGHTFRAME - Ranger des fichiers de la médiathèque
 * POST /api/sites/:siteId/media/move → { media_ids: [...], folder_id: "…" | null (racine) }
 *
 * Ranger un fichier ne change pas son adresse : aucune page n'est touchée.
 */

import { error, json } from '@sveltejs/kit';
import * as z from 'zod';
import type { RequestHandler } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { moveMedia } from '#lib/server/media-folders.js';
import { throwFolderRefusal } from '#lib/server/media-folders-http.js';
import { m } from '#lib/paraglide/messages.js';

const move = z.object({
  media_ids: z.array(z.string().min(1).max(64)).min(1),
  folder_id: z.string().min(1).max(64).nullable()
});

export const POST: RequestHandler = async ({ params, locals, request }) => {
  await requireSiteAccess({ locals }, params.siteId, 'author');
  const db = getServerD1();
  if (!db) throw error(503, m.common_no_db());
  const parsed = move.safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw error(400, m.media_move_failed());
  try {
    return json({ moved: await moveMedia(db, params.siteId, parsed.data.media_ids, parsed.data.folder_id) });
  } catch (err) {
    throwFolderRefusal(err);
  }
};
