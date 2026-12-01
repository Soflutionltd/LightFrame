/**
 * LIGHTFRAME - Dossiers de la médiathèque
 * GET  /api/sites/:siteId/media/folders → dossiers du site
 * POST /api/sites/:siteId/media/folders → nouveau dossier ({ name, parent_id? })
 */

import { error, json } from '@sveltejs/kit';
import * as z from 'zod';
import type { RequestHandler } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { createFolder, listFolders } from '#lib/server/media-folders.js';
import { throwFolderRefusal } from '#lib/server/media-folders-http.js';
import { m } from '#lib/paraglide/messages.js';

const newFolder = z.object({ name: z.string(), parent_id: z.string().min(1).max(64).nullish() });

export const GET: RequestHandler = async ({ params, locals }) => {
  await requireSiteAccess({ locals }, params.siteId, 'author');
  const db = getServerD1();
  if (!db) throw error(503, m.common_no_db());
  return json({ folders: await listFolders(db, params.siteId) }, { headers: { 'cache-control': 'private, no-store' } });
};

export const POST: RequestHandler = async ({ params, locals, request }) => {
  await requireSiteAccess({ locals }, params.siteId, 'author');
  const db = getServerD1();
  if (!db) throw error(503, m.common_no_db());
  const parsed = newFolder.safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw error(400, m.media_folder_err_failed());
  try {
    return json(await createFolder(db, params.siteId, parsed.data.name, parsed.data.parent_id ?? null), { status: 201 });
  } catch (err) {
    throwFolderRefusal(err);
  }
};
