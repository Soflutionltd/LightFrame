/**
 * Endpoint interne pour le hook `reroute` (client + serveur).
 * Résout /admin/… → /app/sites/{id}/… si instance mono-site.
 */
import type { RequestHandler } from './$types';
import { monoAdminInternalPath } from '#lib/server/mono-admin.js';

export const GET: RequestHandler = async ({ url }) => {
	const pathname = url.searchParams.get('pathname') || '';
	const internal = await monoAdminInternalPath(pathname);
	return Response.json({ pathname: internal });
};
