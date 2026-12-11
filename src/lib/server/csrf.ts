/**
 * LIGHTFRAME — Refus des formulaires envoyés depuis un autre site.
 *
 * Même règle que le contrôle intégré de SvelteKit, coupé dans vite.config.ts parce qu'il ne sait pas
 * faire d'exception : les assistants IA (Claude, ChatGPT) échangent leur code d'autorisation depuis
 * leurs serveurs, sans en-tête Origin, et il les refusait.
 */

const FORM_CONTENT_TYPES = ['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain', 'application/x-sveltekit-formdata'];
const UNSAFE_METHODS = ['POST', 'PUT', 'PATCH', 'DELETE'];

/**
 * Points OAuth appelés de serveur à serveur. Aucun ne s'appuie sur le cookie de session : un code
 * avec sa preuve PKCE, un jeton de rafraîchissement ou l'identité du client prouve l'appelant, donc
 * un formulaire forgé depuis un autre site n'y gagne rien.
 */
const SERVER_TO_SERVER_PATHS = [
	'/api/auth/oauth2/token',
	'/api/auth/oauth2/revoke',
	'/api/auth/oauth2/introspect',
	'/api/hub/v1/pair/exchange',
	'/api/hub/v1/sso'
];

import { extractMobileBearer } from '#lib/server/mobile/sessions.js';

export function isCrossSiteFormForbidden(request: Request, url: URL): boolean {
	if (!UNSAFE_METHODS.includes(request.method)) return false;
	const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() ?? '';
	// Sans type déclaré, le navigateur peut avoir envoyé un formulaire : traité comme tel.
	if (contentType && !FORM_CONTENT_TYPES.includes(contentType)) return false;
	if (request.headers.get('origin') === url.origin) return false;
	// Un jeton Bearer mobile n'est jamais envoyé par un formulaire HTML cross-site : autorise les envois multipart (photos) depuis l'app mobile.
	if (url.pathname.startsWith('/api/') && extractMobileBearer(request)) return false;
	return !SERVER_TO_SERVER_PATHS.includes(url.pathname);
}
