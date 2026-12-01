/**
 * LIGHTFRAME — Nom d'un assistant IA connecté, tel qu'il s'est présenté à la connexion
 * (table `oauthClient` de la base d'authentification).
 */
import { env } from 'cloudflare:workers';

export const UNNAMED_ASSISTANT = 'Assistant';
const MAX_NAME = 60;

export async function assistantName(clientId: string): Promise<string> {
	const db = env.AUTH_DB;
	if (!db) return UNNAMED_ASSISTANT;
	// Ce nom n'est qu'une étiquette dans la liste des présents : une lecture en échec ne doit pas annuler l'écriture de la page.
	const row = await db
		.prepare('SELECT name FROM oauthClient WHERE clientId = ?1')
		.bind(clientId)
		.first<{ name: string | null }>()
		.catch(() => null);
	return row?.name?.trim().slice(0, MAX_NAME) || UNNAMED_ASSISTANT;
}
