import type { RequestHandler } from './$types';
import { getServerDb } from '#lib/db/server.js';
import { requireApiKey } from '#lib/server/v1/auth.js';

export const GET: RequestHandler = async ({ request }) => {
  const auth = await requireApiKey(request, 'sites:read');
  const db = getServerDb();
  // L'API v1 ne sert que les sites dont la clé appartient au propriétaire.
  let sites = (await db.getSites(auth.userId)).filter((s) => s.user_id === auth.userId);
  if (auth.siteId) sites = sites.filter((s) => s.id === auth.siteId);
  return Response.json({ sites });
};
