/**
 * LIGHTFRAME - Comptes à nommer avant de publier
 * GET /api/pages/:pageId/editors  → qui a modifié la page depuis sa dernière publication
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { unpublishedEditors } from '#lib/server/cms/pages.js';
import { requirePageAccess } from '#lib/server/site-access.js';

export const GET: RequestHandler = async ({ params, locals }) => {
  const { userId } = await requirePageAccess({ locals }, params.pageId, 'author');
  const editors = await unpublishedEditors(params.pageId, userId);
  return json({ editors }, { headers: { 'cache-control': 'private, no-store' } });
};
