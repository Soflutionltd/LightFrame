/**
 * LIGHTFRAME - Journal des modifications d'une page
 * GET /api/pages/:pageId/changes → écritures du brouillon (auteurs, blocs touchés), chacune
 *     avec la version qui garde le brouillon d'avant quand il y en a une
 */

import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { hasD1 } from '#lib/db/server.js';
import { listPageJournal } from '#lib/server/cms/pages.js';
import { requirePageAccess } from '#lib/server/site-access.js';
import { m } from '#lib/paraglide/messages.js';

export const GET: RequestHandler = async ({ params, locals }) => {
  await requirePageAccess({ locals }, params.pageId, 'author');
  if (!hasD1()) throw error(503, m.common_no_db());

  return Response.json({ changes: await listPageJournal(params.pageId) });
};
