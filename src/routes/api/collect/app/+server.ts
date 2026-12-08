/**
 * LIGHTFRAME - Collecte des statistiques d'application (extension `appstats`).
 * POST /api/collect/app, clé d'envoi en `Authorization: Bearer` (droit `appstats:write`), un
 * événement JSON par requête : 204 accepté, 400, 401, 403, 413 ou 429 sinon. Jamais de cache,
 * pas d'en-têtes CORS : une application native n'en a pas besoin.
 */
import type { RequestHandler } from './$types';
import { collectAppEvent } from '#lib/server/appstats/collect.js';

export const POST: RequestHandler = ({ request, getClientAddress }) =>
	collectAppEvent({ request, clientAddress: getClientAddress() });
