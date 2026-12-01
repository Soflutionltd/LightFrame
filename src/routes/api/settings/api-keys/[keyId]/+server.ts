/**
 * DELETE /api/settings/api-keys/:keyId — revoke
 */

import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { resolveKeysDb, revokeApiKey } from '#lib/server/api-keys.js';

export const DELETE: RequestHandler = async ({ params, locals }) => {
  const user = (locals as { user?: { id: string } }).user;
  if (!user) throw error(401, 'Non authentifié');
  const d1 = resolveKeysDb();
  if (!d1) throw error(503, 'D1 requis');

  const ok = await revokeApiKey(d1, user.id, params.keyId);
  if (!ok) throw error(404, 'Clé introuvable');
  return Response.json({ ok: true });
};
