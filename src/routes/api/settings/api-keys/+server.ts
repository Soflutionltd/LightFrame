/**
 * Admin session auth — manage API keys
 * GET  /api/settings/api-keys
 * POST /api/settings/api-keys  { name, siteId?, scopes? }
 * Une clé d'envoi (`appstats:write`) porte ce seul droit et un site obligatoire.
 */

import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import { APP_EVENTS_SCOPE, createApiKey, isAppEventsKey, isKnownScope, listApiKeys, resolveKeysDb } from '#lib/server/api-keys.js';
import { getServerDb } from '#lib/db/server.js';

export const GET: RequestHandler = async ({ locals }) => {
  const user = (locals as { user?: { id: string } }).user;
  if (!user) throw error(401, 'Non authentifié');
  const d1 = resolveKeysDb();
  if (!d1) throw error(503, 'D1 requis');
  const keys = await listApiKeys(d1, user.id);
  return Response.json({ keys });
};

export const POST: RequestHandler = async ({ request, locals }) => {
  const user = (locals as { user?: { id: string } }).user;
  if (!user) throw error(401, 'Non authentifié');
  const d1 = resolveKeysDb();
  if (!d1) throw error(503, 'D1 requis');

  const body = z
    .object({
      name: z.string().min(1).max(80),
      siteId: z.string().nullable().optional(),
      scopes: z.array(z.string().refine(isKnownScope, 'Droit inconnu')).optional()
    })
    .parse(await request.json());

  // Clé d'envoi (embarquée dans une application) : ce droit seul, et toujours pour un site précis.
  if (body.scopes?.includes(APP_EVENTS_SCOPE) && (!isAppEventsKey(body.scopes) || !body.siteId)) {
    throw error(400, `Le droit ${APP_EVENTS_SCOPE} se donne seul, à une clé liée à un site.`);
  }

  // L'API v1 ne sert que les sites du propriétaire de la clé.
  if (body.siteId) {
    const site = await getServerDb().getSite(body.siteId);
    if (!site || site.user_id !== user.id) throw error(404, 'Site introuvable');
  }

  const created = await createApiKey(d1, {
    userId: user.id,
    name: body.name,
    siteId: body.siteId,
    scopes: body.scopes
  });

  return Response.json(
    {
      key: created.record,
      /** Shown once — store securely */
      secret: created.plain
    },
    { status: 201 }
  );
};
