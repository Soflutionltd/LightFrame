import type { PageServerLoad } from './$types';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import { isSupabaseConfigured } from '#lib/supabase/client.js';

export const load: PageServerLoad = async ({ params }) => {
  // Mode démo (sans base) : la page affiche ses articles d'exemple.
  const posts = hasD1() || isSupabaseConfigured ? await getServerDb().getPosts(params.siteId) : [];
  return {
    siteId: params.siteId,
    posts,
    writable: hasD1()
  };
};
