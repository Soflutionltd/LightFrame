/**
 * LIGHTFRAME — Auth helpers for /api/v1 (Bearer API keys).
 */

import { error } from '@sveltejs/kit';
import {
  authenticateBearer,
  hasScope,
  resolveKeysDb,
  type ApiKeyAuth
} from '#lib/server/api-keys.js';

/** Le droit est obligatoire : aucune route de l'API v1 ne s'ouvre à une clé qui ne le porte pas (clé d'envoi comprise). */
export async function requireApiKey(
  request: Request,
  requiredScope: string
): Promise<ApiKeyAuth> {
  const d1 = resolveKeysDb();
  if (!d1) throw error(503, 'D1 required for API v1');

  const auth = await authenticateBearer(d1, request.headers.get('authorization'));
  if (!auth) throw error(401, 'Invalid or missing API key');

  if (!hasScope(auth.scopes, requiredScope)) {
    throw error(403, `Missing scope: ${requiredScope}`);
  }

  return auth;
}

/** Ensure the key may access this site (null site_id = all sites owned via getServerDb checks). */
export function assertSiteAccess(auth: ApiKeyAuth, siteId: string) {
  if (auth.siteId && auth.siteId !== siteId) {
    throw error(403, 'API key is not allowed for this site');
  }
}
