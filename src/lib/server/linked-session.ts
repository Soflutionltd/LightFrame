/**
 * LIGHTFRAME — Session vue par un écran relié (`GET /api/linked/session`).
 *
 * Un écran relié est servi par un autre Worker sur le même nom d'hôte : il reçoit donc les cookies
 * de l'admin, et les transmet ici pour savoir qui est connecté et avec quel rôle sur le site de
 * l'instance. Aucune réponse ne doit rester dans un cache : `Cache-Control: no-store` partout.
 */

import { isSiteInstance, resolveAdminPrimarySite } from './site-loader.js';
import { getSiteRole, type SiteRole } from './site-access.js';

export interface LinkedSession {
	user: { id: string; email: string; name: string | null };
	site: { id: string };
	role: SiteRole;
}

type LinkedSessionError = 'unauthenticated' | 'forbidden' | 'not_found';

function answer(status: number, body: LinkedSession | { error: LinkedSessionError }): Response {
	return Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
}

interface SessionAccount {
	id: string;
	email: string;
	name: string | null;
	twoFactorEnabled: boolean;
}

function sessionAccount(user: unknown): SessionAccount | null {
	if (typeof user !== 'object' || user === null) return null;
	const { id, email, name, twoFactorEnabled } = user as Record<string, unknown>;
	if (typeof id !== 'string' || !id || typeof email !== 'string') return null;
	return { id, email, name: typeof name === 'string' ? name : null, twoFactorEnabled: twoFactorEnabled === true };
}

export async function linkedSessionResponse(locals: { user?: unknown }): Promise<Response> {
	// Hors instance mono-site, aucun site n'est « celui de l'hôte » : le point d'accès n'existe pas.
	if (!isSiteInstance()) return answer(404, { error: 'not_found' });

	const account = sessionAccount(locals.user);
	if (!account) return answer(401, { error: 'unauthenticated' });
	// hooks.server.ts refuse déjà ce chemin à un compte sans double authentification ; la règle est
	// redite ici pour ne pas dépendre de la seule liste des chemins exemptés.
	if (!account.twoFactorEnabled) return answer(403, { error: 'forbidden' });

	const site = await resolveAdminPrimarySite();
	if (!site) return answer(404, { error: 'not_found' });

	const role = await getSiteRole(site, account.id);
	if (!role) return answer(403, { error: 'forbidden' });

	return answer(200, {
		user: { id: account.id, email: account.email, name: account.name },
		site: { id: site.id },
		role
	});
}
