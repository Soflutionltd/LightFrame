/**
 * LIGHTFRAME — Session vue par un écran relié (`GET /api/linked/session`).
 *
 * Un écran relié est servi par un autre Worker sur le même nom d'hôte : il reçoit donc les cookies
 * de l'admin, et les transmet ici pour savoir qui est connecté et avec quel rôle sur le site de
 * l'instance. Aucune réponse ne doit rester dans un cache : `Cache-Control: no-store` partout.
 */

import { getServerD1 } from '#lib/db/server.js';
import { getEnvString } from './platform.js';
import { hasSiteGrant } from './mcp/site-grants.js';
import { LINKED_ASSERTION_HEADER, verifyLinkedAssertion } from './linked-assertion.js';
import { isSiteInstance, resolveAdminPrimarySite } from './site-loader.js';
import { getSiteRole, type SiteRole } from './site-access.js';

export interface LinkedSession {
	user: { id: string; email: string; name: string | null };
	site: { id: string };
	role: SiteRole;
	via?: 'mcp';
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

export async function linkedSessionResponse(
	locals: { user?: unknown },
	request?: Pick<Request, 'headers'>
): Promise<Response> {
	// Hors instance mono-site, aucun site n'est « celui de l'hôte » : le point d'accès n'existe pas.
	if (!isSiteInstance()) return answer(404, { error: 'not_found' });

	const account = sessionAccount(locals.user);
	if (account) {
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

	const rawAssertion = request?.headers.get(LINKED_ASSERTION_HEADER);
	if (!rawAssertion) return answer(401, { error: 'unauthenticated' });

	const secret = getEnvString('BETTER_AUTH_SECRET');
	if (!secret) return answer(401, { error: 'unauthenticated' });

	const assertion = await verifyLinkedAssertion(rawAssertion, secret);
	if (!assertion) return answer(401, { error: 'unauthenticated' });

	const site = await resolveAdminPrimarySite();
	if (!site) return answer(404, { error: 'not_found' });
	if (assertion.siteId !== site.id) return answer(403, { error: 'forbidden' });

	const d1 = getServerD1();
	if (!d1) return answer(403, { error: 'forbidden' });
	const granted = await hasSiteGrant(
		d1,
		{ userId: assertion.sub, clientId: assertion.clientId },
		site.id
	);
	if (!granted) return answer(403, { error: 'forbidden' });

	const role = await getSiteRole(site, assertion.sub);
	if (!role) return answer(403, { error: 'forbidden' });

	return answer(200, {
		user: { id: assertion.sub, email: assertion.email ?? '', name: null },
		site: { id: site.id },
		role,
		via: 'mcp'
	});
}
