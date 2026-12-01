/**
 * LIGHTFRAME — Documents de découverte OAuth (RFC 8414, RFC 9728).
 *
 * Un assistant IA qui reçoit un 401 de /mcp vient lire ici où et comment s'autoriser. Better Auth
 * sert ces documents à la racine du site, sous l'adresse appelée.
 */
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getAuth } from '#lib/server/auth-instance.js';

export const GET: RequestHandler = async ({ request, url }) => {
	const auth = getAuth(url.origin);
	if (!auth) throw error(404, 'Not found');
	return auth.handler(request);
};
