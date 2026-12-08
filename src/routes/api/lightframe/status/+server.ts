/**
 * LIGHTFRAME — État de l'instance, lu par le déploiement de flotte.
 * GET /api/lightframe/status → version installée + réglage des mises à jour.
 * Public : n'expose rien de plus que ce qu'affiche un pied de page « v1.2.3 ».
 */

import type { RequestHandler } from './$types';
import { getAutoUpdate, installedAt, installedVersion, instanceSlug } from '#lib/server/updates.js';

export const GET: RequestHandler = async () => {
  return Response.json(
    {
      product: 'lightframe',
      version: installedVersion(),
      installedAt: await installedAt(),
      instance: instanceSlug(),
      autoUpdate: await getAutoUpdate()
    },
    { headers: { 'cache-control': 'no-store' } }
  );
};
