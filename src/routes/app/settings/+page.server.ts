import type { PageServerLoad } from './$types';
import { listApiKeys, resolveKeysDb } from '#lib/server/api-keys.js';
import { getServerDb, hasD1 } from '#lib/db/server.js';

export const load: PageServerLoad = async ({ locals }) => {
  const user = (locals as { user?: { id: string } }).user;
  const d1 = resolveKeysDb();
  let keys: Awaited<ReturnType<typeof listApiKeys>> = [];
  let sites: Awaited<ReturnType<ReturnType<typeof getServerDb>['getSites']>> = [];

  if (user && d1) {
    try {
      keys = await listApiKeys(d1, user.id);
      sites = (await getServerDb().getSites(user.id)).filter((s) => s.user_id === user.id);
    } catch {
      keys = [];
    }
  }

  return {
    keys,
    sites,
    writable: hasD1() && Boolean(user)
  };
};
