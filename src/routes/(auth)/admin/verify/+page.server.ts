/**
 * LIGHTFRAME — Chargement serveur de la page de vérification 2FA (/admin/verify).
 * Informe l'écran de l'état de l'envoi d'e-mails afin de ne jamais proposer un code par e-mail
 * impossible à délivrer.
 */
import { env } from 'cloudflare:workers';
import type { PageServerLoad } from './$types';
import { isEmailConfigured } from '#lib/server/email.js';

export const load: PageServerLoad = async () => {
	return {
		emailConfigured: await isEmailConfigured(env as unknown as Record<string, unknown>)
	};
};
