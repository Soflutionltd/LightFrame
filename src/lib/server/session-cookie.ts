/**
 * LIGHTFRAME — La requête porte-t-elle un cookie de session ?
 *
 * Sans ce cookie, personne n'est connecté : le serveur ne charge pas l'authentification et la page
 * peut venir du cache. Le nom contient toujours `session_token` (`better-auth.session_token`,
 * avec le préfixe `__Secure-` en HTTPS). La valeur n'est pas vérifiée ici : seule l'authentification
 * dit si la session est valable.
 */
export function hasSessionCookie(request: Request): boolean {
	return (request.headers.get('cookie') ?? '').includes('session_token');
}
