/**
 * LIGHTFRAME — En-têtes posés par le serveur sur les requêtes qu'il adresse à la salle
 * d'une page, après contrôle d'accès. La salle n'est joignable que par lui.
 */
export const ROOM_HEADERS = {
	page: 'x-lf-room-page',
	client: 'x-lf-room-client',
	user: 'x-lf-room-user',
	name: 'x-lf-room-name',
	sessionExpiresAt: 'x-lf-room-session-expires',
	/** `1` : connexion d'un aperçu, en lecture seule. */
	viewer: 'x-lf-room-viewer'
} as const;
