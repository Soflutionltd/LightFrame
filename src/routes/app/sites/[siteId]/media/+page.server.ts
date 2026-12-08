/**
 * LIGHTFRAME - Médiathèque (load serveur)
 * Liste les médias depuis R2+D1 quand disponible ; sinon source='demo'
 * (l'écran montre alors des médias de démonstration, sans rien enregistrer).
 */

import type { PageServerLoad } from './$types';
import { getServerD1, getServerStorage, hasR2 } from '#lib/db/server.js';
import { listFolders } from '#lib/server/media-folders.js';

export const load: PageServerLoad = async ({ params }) => {
  if (!hasR2()) {
    return { siteId: params.siteId, source: 'demo' as const, items: [], folders: [] };
  }

  const storage = getServerStorage();
  const db = getServerD1();
  const [items, folders] = await Promise.all([storage.list(params.siteId), db ? listFolders(db, params.siteId) : []]);
  return { siteId: params.siteId, source: 'r2' as const, items, folders };
};
