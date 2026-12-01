/**
 * LIGHTFRAME - Un dossier de la médiathèque
 * PATCH  /api/sites/:siteId/media/folders/:folderId → renommer ({ name })
 * DELETE /api/sites/:siteId/media/folders/:folderId → supprimer le dossier seul : ses fichiers et
 *                                                     ses sous-dossiers remontent d'un niveau
 */

import { error, json } from '@sveltejs/kit';
import * as z from 'zod';
import type { RequestHandler } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { deleteFolder, renameFolder } from '#lib/server/media-folders.js';
import { throwFolderRefusal } from '#lib/server/media-folders-http.js';
import { m } from '#lib/paraglide/messages.js';

export const PATCH: RequestHandler = async ({ params, locals, request }) => {
  await requireSiteAccess({ locals }, params.siteId, 'author');
  const db = getServerD1();
  if (!db) throw error(503, m.common_no_db());
  const parsed = z.object({ name: z.string() }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw error(400, m.media_folder_err_failed());
  try {
    return json(await renameFolder(db, params.siteId, params.folderId, parsed.data.name));
  } catch (err) {
    throwFolderRefusal(err);
  }
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
  await requireSiteAccess({ locals }, params.siteId, 'editor');
  const db = getServerD1();
  if (!db) throw error(503, m.common_no_db());
  try {
    const { parentId } = await deleteFolder(db, params.siteId, params.folderId);
    return json({ ok: true, parent_id: parentId });
  } catch (err) {
    throwFolderRefusal(err);
  }
};
