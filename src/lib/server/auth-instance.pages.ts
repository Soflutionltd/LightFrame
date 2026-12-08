/**
 * LIGHTFRAME — Authentification de la sortie « pages » (Worker public léger) : personne n'y est
 * connecté.
 *
 * Remplace `auth-instance.ts` dans `npm run build:pages` (alias de vite.config.ts). L'aiguillage
 * envoie à l'application complète toute requête qui porte un cookie de session : ce Worker ne voit
 * que des visiteurs anonymes, et n'embarque donc ni Better Auth ni ses dépendances (~2 Mio).
 */
import type { Auth } from '#lib/auth.js';

export function getAuth(_origin: string): Auth | null {
	return null;
}
