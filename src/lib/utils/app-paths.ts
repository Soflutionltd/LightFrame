/**
 * LIGHTFRAME — Adresses servies seulement par l'application complète.
 *
 * Sur Cloudflare, les pages publiques d'un site viennent d'un Worker léger (sortie « pages », voir
 * scripts/build/route-targets.mjs), qui ne contient ni l'administration, ni la connexion, ni l'API,
 * ni le panier. Ces préfixes disent quelles adresses lui échappent : l'aiguillage les envoie à
 * l'application, et une page publique les ouvre par un chargement complet. Un test vérifie qu'ils
 * suivent le classement des routes.
 */
import { contentLangOf, stripLangPrefix } from '#lib/content-i18n/lang.js';

export const APP_PATH_PREFIXES = [
	// Routes du groupe (auth) : connexion, administration du site, invitations, OAuth.
	'/admin',
	'/callback',
	'/invitation',
	'/login',
	'/oauth',
	'/reset-password',
	'/signup',
	'/super-admin',
	// Autres routes de l'application.
	'/.well-known',
	'/api',
	'/app',
	'/cart',
	'/download',
	'/lf-design',
	'/lf-preview',
	'/lf-speed',
	'/mcp',
	'/order',
	'/setup',
	'/sites',
	'/updates'
] as const;

/** L'adresse (avec ou sans préfixe de langue, `/en/cart`) n'existe que dans l'application. */
export function isAppPath(pathname: string): boolean {
	const path = contentLangOf(pathname) ? stripLangPrefix(pathname) : pathname;
	return APP_PATH_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}
