/**
 * LIGHTFRAME — Serveur MCP du site (assistants IA connectés par OAuth).
 *
 * POST /mcp : appel d'un assistant, avec le jeton d'accès remis après l'accord de la personne.
 * Sans jeton valable, la réponse 401 indique où lire les modalités d'autorisation (RFC 9728).
 */
import { env } from 'cloudflare:workers';
import { error, redirect } from '@sveltejs/kit';
import { requireMcpAuth } from '@better-auth/mcp';
import { createMcpHandler } from '@modelcontextprotocol/server';
import type { RequestHandler } from './$types';
import { mcpResourceUrl } from '#lib/auth.js';
import { getAuth } from '#lib/server/auth-instance.js';
import { buildMcpServer } from '#lib/server/mcp/server.js';
import { requestContext } from '#lib/server/security/events.js';
import { isSiteInstance } from '#lib/server/site-loader.js';

// Une personne qui ouvre l'adresse dans son navigateur arrive sur la page qui explique la connexion.
export const GET: RequestHandler = () => {
	throw redirect(302, isSiteInstance() ? '/admin/connect' : '/app');
};

export const POST: RequestHandler = async (event) => {
	const { request, url } = event;
	const auth = getAuth(url.origin);
	const db = env.AUTH_DB;
	if (!auth || !db) throw error(503, 'Service unavailable');

	const resource = mcpResourceUrl(url.origin);
	const handleAuthenticated = requireMcpAuth(
		auth,
		async (authenticatedRequest, accessTokenClaims) => {
			const userId = accessTokenClaims.sub;
			const clientId = accessTokenClaims.azp;
			if (!userId || typeof clientId !== 'string') throw error(401, 'The access token names no user');

			// Un jeton d'accès se vérifie par sa seule signature : cette lecture est ce qui rend
			// « Déconnecter » effectif tout de suite, même avec un jeton encore valable.
			const consent = await db
				.prepare('SELECT id FROM oauthConsent WHERE userId = ?1 AND clientId = ?2 LIMIT 1')
				.bind(userId, clientId)
				.first<{ id: string }>();
			// Même exigence que pour entrer dans l'administration : sans double authentification active,
			// le compte n'agit pas, lui ou un assistant en son nom.
			const account = await db.prepare('SELECT twoFactorEnabled, email FROM user WHERE id = ?1').bind(userId).first<{ twoFactorEnabled: number | null; email: string | null }>();
			if (!consent || account?.twoFactorEnabled !== 1) {
				// Même réponse qu'un jeton absent : l'assistant relance une autorisation.
				return new Response(
					JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'This assistant was disconnected from the account' }, id: null }),
					{
						status: 401,
						headers: {
							'content-type': 'application/json',
							'www-authenticate': `Bearer error="invalid_token", resource_metadata="${new URL('/.well-known/oauth-protected-resource/mcp', resource).href}"`,
							'access-control-expose-headers': 'WWW-Authenticate'
						}
					}
				);
			}

			// Un serveur par requête, limité aux droits du compte du jeton.
			return createMcpHandler(() => buildMcpServer({ userId, clientId, origin: url.origin, email: account.email, context: requestContext(event) })).fetch(authenticatedRequest);
		},
		{ resource }
	);
	return handleAuthenticated(request);
};
