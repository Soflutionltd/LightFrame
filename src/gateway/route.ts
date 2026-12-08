/**
 * LIGHTFRAME — Aiguillage : quel Worker sert cette requête ?
 *
 * Sur Cloudflare, un site a trois Workers : l'aiguillage (`<slug>-web`, qui porte le domaine), le
 * Worker des pages publiques (`<slug>-pages`, sortie « pages », ~1,4 Mio) et l'application complète
 * (`<slug>`, ~9 Mio). L'aiguillage ne fait que choisir : il démarre en quelques millisecondes, et
 * un visiteur anonyme n'attend jamais le démarrage de l'application.
 *
 * Vont aux pages : les lectures (GET, HEAD) d'un visiteur sans session ni aperçu, sur une adresse
 * qui n'appartient pas à l'application, et les fichiers du build (`/_app/immutable/…`, dont le
 * Worker des pages porte les deux jeux). Tout le reste va à l'application : formulaires, API,
 * administration, connexion, panier, aperçus, et toute requête d'un membre connecté.
 */
import { isAppPath } from '#lib/utils/app-paths.js';

export type GatewayTarget = 'pages' | 'app';

/** Cookies qui changent la page servie : session d'un membre (`…session_token`), aperçu partagé. */
const PRIVATE_COOKIE = /(?:^|;\s*)(?:__Secure-)?[\w.-]*session_token=|(?:^|;\s*)lf_preview=/;

/** Fichiers à nom unique (empreinte du contenu) : identiques quel que soit le Worker qui les sert. */
const IMMUTABLE_ASSETS = '/_app/immutable/';

export function hasPrivateCookie(request: Request): boolean {
	return PRIVATE_COOKIE.test(request.headers.get('cookie') ?? '');
}

export function routeRequest(request: Request): GatewayTarget {
	const { pathname } = new URL(request.url);
	if (request.method !== 'GET' && request.method !== 'HEAD') return 'app';
	if (pathname.startsWith(IMMUTABLE_ASSETS)) return 'pages';
	if (hasPrivateCookie(request)) return 'app';
	return isAppPath(pathname) ? 'app' : 'pages';
}
