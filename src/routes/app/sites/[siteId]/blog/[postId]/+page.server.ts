import type { PageServerLoad } from './$types';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import { isSupabaseConfigured } from '#lib/supabase/client.js';

export const load: PageServerLoad = async ({ params }) => {
  const found = hasD1() || isSupabaseConfigured ? await getServerDb().getPost(params.postId) : null;
  const post = found && found.site_id === params.siteId ? found : null;
  return {
    siteId: params.siteId,
    postId: params.postId,
    post,
    writable: hasD1()
  };
};
