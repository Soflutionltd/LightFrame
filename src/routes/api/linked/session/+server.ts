/**
 * LIGHTFRAME — Qui est connecté, vu par un écran relié (autre Worker du même hôte).
 * GET /api/linked/session → compte, site de l'instance et rôle ; 401, 403 ou 404 sinon.
 * Session par cookie (les mêmes que l'admin), double authentification exigée, jamais de cache.
 */

import type { RequestHandler } from './$types';
import { linkedSessionResponse } from '#lib/server/linked-session.js';

export const GET: RequestHandler = ({ locals, request }) => linkedSessionResponse(locals, request);
