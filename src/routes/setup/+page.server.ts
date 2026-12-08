/**
 * LIGHTFRAME — Onboarding / setup (load serveur)
 * Détecte l'environnement self-host (D1/R2/AI) et l'état d'installation.
 */

import { env } from 'cloudflare:workers';
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getServerDb, hasD1, hasR2 } from '#lib/db/server.js';
import { hasAI } from '#lib/ai/server.js';
import { isTwoFactorSatisfied } from '#lib/server/two-factor-guard.js';

export const load: PageServerLoad = async ({ locals }) => {
	const user = (locals as { user?: { id?: string; twoFactorEnabled?: boolean | null } }).user;
	if (user?.id) {
		const satisfied = await isTwoFactorSatisfied(env.AUTH_DB, {
			id: user.id,
			twoFactorEnabled: user.twoFactorEnabled
		});
		if (!satisfied) {
			throw redirect(303, '/admin/2fa-setup?redirect=%2Fsetup');
		}
	}
	const d1 = hasD1();

	let hasSites = false;
	if (d1 && user?.id) {
		const sites = await getServerDb()
			.getSites(user.id)
			.catch(() => []);
		hasSites = sites.length > 0;
	}

	return {
		authed: Boolean(user),
		env: { d1, r2: hasR2(), ai: hasAI() },
		hasSites
	};
};
