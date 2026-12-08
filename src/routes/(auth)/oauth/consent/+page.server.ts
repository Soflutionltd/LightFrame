/**
 * LIGHTFRAME — Autorisation d'un assistant IA (étape de consentement OAuth).
 *
 * L'assistant envoie ici la personne, avec une demande signée par le serveur d'autorisation.
 * Elle voit qui demande l'accès et ce que cela permet, puis accepte ou refuse.
 */
import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { getAuth } from '#lib/server/auth-instance.js';
import { listSitesWithRole } from '#lib/server/mcp/assistant-sites.js';
import { listGrantedSiteIds } from '#lib/server/mcp/site-grants.js';
import { isSiteInstance } from '#lib/server/site-loader.js';
import { assistantDisplayName } from '#lib/utils/assistant-name.js';

export const load: PageServerLoad = async ({ locals, request, url }) => {
	const user = locals.user as { id?: string; email?: string; twoFactorEnabled?: boolean | null } | undefined;
	// La demande signée voyage avec la personne : le parcours reprend après la connexion.
	if (!user) throw redirect(302, `${isSiteInstance() ? '/admin/login' : '/login'}${url.search}`);
	// Un assistant agit avec les droits du compte : même exigence que pour entrer dans l'administration.
	if (user.twoFactorEnabled !== true) throw redirect(302, '/admin/2fa-setup');

	const auth = getAuth(url.origin);
	if (!auth) throw error(503, 'Service unavailable');
	const clientId = url.searchParams.get('client_id');
	if (!clientId) throw error(400, 'Missing client');

	const client = await auth.api.getOAuthClientPublic({ query: { client_id: clientId }, headers: request.headers });

	// Un assistant identifié par un document de métadonnées a une adresse pour identifiant :
	// son nom de domaine dit qui demande, quel que soit le nom qu'il s'est donné.
	const clientHost = URL.canParse(clientId) ? new URL(clientId).hostname : null;

	// Un assistant enregistré à la volée choisit librement son nom : l'adresse où l'accord sera renvoyé,
	// contrôlée par le serveur d'autorisation avant d'arriver ici, est la seule chose qui dit où il va.
	const redirectUri = url.searchParams.get('redirect_uri');
	if (!redirectUri || !URL.canParse(redirectUri)) throw error(400, 'Missing redirect');
	const target = new URL(redirectUri);
	const returnTo = target.host || `${target.protocol}//`;

	// L'accord ne donne accès à aucun site : la personne coche ceux que l'assistant pourra voir.
	const userId = user.id;
	if (!userId) throw error(401, 'Not signed in');
	const d1 = getServerD1();
	const granted = d1 ? await listGrantedSiteIds(d1, { userId, clientId }) : [];
	const sites = (await listSitesWithRole(userId)).map(({ site }) => ({ id: site.id, name: site.name }));

	return { clientId, clientName: assistantDisplayName(client.client_name), clientHost, returnTo, userEmail: user.email ?? '', siteHost: url.host, sites, granted, canGrant: Boolean(d1) };
};
