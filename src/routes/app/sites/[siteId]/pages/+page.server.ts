/**
 * LIGHTFRAME - Pages list (server load)
 * Charge le site + ses pages depuis getServerDb (D1).
 */

import type { PageServerLoad } from './$types';
import { getServerDb, hasD1 } from '#lib/db/server.js';

export const load: PageServerLoad = async ({ params }) => {
  const { siteId } = params;
  // Sans D1 (vite dev seul) : liste vide, l'écran passe en démonstration.
  if (!hasD1()) return { siteId, site: null, pages: [], writable: false };
  const db = getServerDb();

  let site = null;
  let pages: Awaited<ReturnType<typeof db.getPageSummaries>> = [];

  try {
    [site, pages] = await Promise.all([db.getSite(siteId), db.getPageSummaries(siteId)]);
  } catch {
    // Lecture en échec → liste vide
  }

  return { siteId, site, pages, writable: hasD1() };
};
