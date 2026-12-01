import type { PageServerLoad } from './$types';
import { getServerDb, hasD1 } from '#lib/db/server.js';

export const load: PageServerLoad = async ({ params }) => {
  const db = getServerDb();
  let menus: Awaited<ReturnType<typeof db.getMenus>> = [];
  try {
    menus = await db.getMenus(params.siteId);
  } catch {
    menus = [];
  }
  return {
    siteId: params.siteId,
    menus,
    writable: hasD1()
  };
};
