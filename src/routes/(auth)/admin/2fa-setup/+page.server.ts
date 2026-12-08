/**
 * LIGHTFRAME — Chargement serveur de l'activation obligatoire de la 2FA (/admin/2fa-setup).
 * Redirige vers la connexion si aucune session n'existe, et vers l'admin si un jeton TOTP vérifié
 * est déjà en place. Informe aussi la page de l'état de l'envoi d'e-mails (secours OTP).
 */
import { env } from 'cloudflare:workers';
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { isEmailConfigured } from '#lib/server/email.js';
import { isSiteInstance } from '#lib/server/site-loader.js';
import { isTwoFactorSatisfied } from '#lib/server/two-factor-guard.js';
import { afterSignInPath } from '#lib/utils/after-sign-in.js';

type SessionUser = { id?: unknown; email?: unknown; twoFactorEnabled?: boolean | null };

export const load: PageServerLoad = async ({ locals, url }) => {
	const user = locals.user as SessionUser | undefined;
	if (!user || typeof user.id !== 'string') {
		throw redirect(303, isSiteInstance() ? '/admin/login' : '/admin');
	}

	const satisfied = await isTwoFactorSatisfied(env.AUTH_DB, {
		id: user.id,
		twoFactorEnabled: user.twoFactorEnabled
	});
	if (satisfied) {
		throw redirect(303, afterSignInPath(url.searchParams));
	}

	return {
		email: typeof user.email === 'string' ? user.email : '',
		emailConfigured: await isEmailConfigured(env as unknown as Record<string, unknown>)
	};
};
