import type { PageServerLoad } from './$types';
import { getServerDb, hasD1 } from '#lib/db/server.js';

export const load: PageServerLoad = async ({ params }) => {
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
