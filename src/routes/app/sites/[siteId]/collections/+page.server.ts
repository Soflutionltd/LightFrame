import type { PageServerLoad } from './$types';
import { getServerDb, hasD1 } from '#lib/db/server.js';

export const load: PageServerLoad = async ({ params }) => {
  // Sans D1 (vite dev seul) : l'écran affiche ses collections de démonstration.
  if (!hasD1()) return { siteId: params.siteId, collections: [], writable: false };
  const db = getServerDb();
  let collections: Awaited<ReturnType<typeof db.getCollections>> = [];
  try {
    collections = await db.getCollections(params.siteId);
  } catch {
    collections = [];
  }
  return {
    siteId: params.siteId,
    collections,
    writable: hasD1()
  };
};
