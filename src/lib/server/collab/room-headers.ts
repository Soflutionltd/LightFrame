/**
 * LIGHTFRAME — En-têtes posés par le serveur sur les requêtes qu'il adresse à la salle
 * d'une page, après contrôle d'accès. La salle n'est joignable que par lui.
 */
export const ROOM_HEADERS = {
	page: 'x-lf-room-page',
	/** Salle d'un site (présence dans l'administration) plutôt que d'une page. */
	site: 'x-lf-room-site',
	client: 'x-lf-room-client',
	user: 'x-lf-room-user',
	name: 'x-lf-room-name',
	sessionExpiresAt: 'x-lf-room-session-expires',
	/** `1` : connexion d'un aperçu, en lecture seule. */
	viewer: 'x-lf-room-viewer'
} as const;

/**
 * Adresse interne de la salle d'un site. Une requête au Durable Object va à la salle du site
 * par cette adresse, que seul le serveur choisit : jamais par un en-tête, que le navigateur
 * peut poser lui-même.
 */
export const SITE_ROOM_HOST = 'site-room';

/** En-têtes réservés au serveur : tout ce qui vient du navigateur sous ces noms est retiré. */
export function stripRoomHeaders(headers: Headers): Headers {
	for (const name of Object.values(ROOM_HEADERS)) headers.delete(name);
	return headers;
}
