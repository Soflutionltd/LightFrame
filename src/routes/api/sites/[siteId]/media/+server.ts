/**
 * LIGHTFRAME - API médias d'un site
 * GET  /api/sites/:siteId/media        → liste les médias (R2 + métadonnées D1)
 * POST /api/sites/:siteId/media        → upload (multipart, champ "file" ; tailles réduites
 *                                        facultatives : `width`, `height`, `variant_<largeur>` ;
 *                                        dossier de rangement facultatif : `folder_id`)
 *
 * Stockage = R2 requis (server-only). En mode Supabase, l'upload passe
 * historiquement par le client.
 */

import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerD1, getServerStorage, hasR2 } from '#lib/db/server.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { readVariantsForm } from '#lib/server/media-variants.js';
import { listFolders, moveMedia } from '#lib/server/media-folders.js';
import { throwFolderRefusal } from '#lib/server/media-folders-http.js';
import { m } from '#lib/paraglide/messages.js';

export const GET: RequestHandler = async ({ params, locals }) => {
  await requireSiteAccess({ locals }, params.siteId, 'author');
  if (!hasR2()) throw error(503, m.media_err_storage());
  const storage = getServerStorage();
  const db = getServerD1();
  const [items, folders] = await Promise.all([storage.list(params.siteId), db ? listFolders(db, params.siteId) : []]);
  return Response.json({ source: 'r2', items, folders });
};

export const POST: RequestHandler = async ({ params, request, locals }) => {
  await requireSiteAccess({ locals }, params.siteId, 'author');
  if (!hasR2()) throw error(503, m.media_err_storage());

  const form = await request.formData();
  const file = form.get('file');
  if (!(file instanceof File)) throw error(400, m.media_err_no_file());

  // Le dossier est contrôlé avant l'envoi : un dossier disparu ne laisse pas de fichier orphelin.
  const folderField = form.get('folder_id');
  const folderId = typeof folderField === 'string' && folderField ? folderField : null;
  const db = getServerD1();
  if (folderId && db && !(await listFolders(db, params.siteId)).some((folder) => folder.id === folderId)) {
    throw error(404, m.media_folder_err_unknown());
  }

  const storage = getServerStorage();
  const uploaded = await storage.upload(params.siteId, file);
  let record = uploaded;
  if (folderId && db) {
    try {
      await moveMedia(db, params.siteId, [uploaded.id], folderId);
      record = { ...uploaded, folder_id: folderId };
    } catch (err) {
      throwFolderRefusal(err);
    }
  }
  // Tailles réduites fabriquées dans le navigateur, quand il sait le faire.
  const variants = readVariantsForm(form);
  if (!variants) return Response.json(record);
  try {
    return Response.json((await storage.setVariants(params.siteId, record.id, variants)) ?? record);
  } catch (cause) {
    // L'image est en place : des tailles refusées ne font pas échouer son envoi. Elle reste
    // signalée « tailles manquantes » dans la médiathèque, d'où elles se régénèrent.
    console.error('[media] tailles réduites refusées à l’envoi', record.id, cause);
    return Response.json(record);
  }
};
