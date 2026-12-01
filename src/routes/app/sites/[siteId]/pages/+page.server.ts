/**
 * LIGHTFRAME - Pages list (server load)
 * Charge le site + ses pages depuis getServerDb (D1 prioritaire, repli Supabase).
 */

import type { PageServerLoad } from './$types';
import { getServerDb, hasD1 } from '#lib/db/server.js';

export const load: PageServerLoad = async ({ params }) => {
  const { siteId } = params;
  const db = getServerDb();

  let site = null;
  let pages: Awaited<ReturnType<typeof db.getPages>> = [];

  try {
    site = await db.getSite(siteId);
    pages = await db.getPages(siteId);
  } catch {
    // Backend indisponible (vite dev sans D1) → liste vide
  }

  return { siteId, site, pages, writable: hasD1() };
};
