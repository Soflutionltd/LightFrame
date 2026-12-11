/**
 * LIGHTFRAME — Page où mener la personne après la connexion ou l'activation de la double
 * authentification. Seules des adresses connues sont suivies (`next`), jamais une adresse libre :
 * aucun lien piégé ne peut renvoyer vers un autre site après la connexion.
 */
const ALLOWED_NEXT = /^(?:\/super-admin\/[A-Za-z0-9_-]{43}|\/admin\/hub-connect)$/;

export function afterSignInPath(params: Pick<URLSearchParams, 'get'>, fallback = '/app'): string {
	const next = params.get('next');
	return next && ALLOWED_NEXT.test(next) ? next : fallback;
}
