/**
 * LIGHTFRAME — Assistant de première installation propriétaire (/setup).
 *
 * 5 étapes pilotées par l'état réel en base :
 *   1. Compte propriétaire (verrouillé par SETUP_TOKEN si configuré, puis verrouillé dès le 1er compte)
 *   2. Double authentification (2FA TOTP obligatoire, intégrée sans ressaisir le mot de passe)
 *   3. Premier site (nom, slug, langue, thème)
 *   4. E-mail (Resend en 1 clic, détection auto Cloudflare env.EMAIL, ou SMTP)
 *   5. IA (facultatif : OpenRouter en 1 clic, Anthropic/OpenAI/Gemini par clé chiffrée, ou Workers AI)
 */

import { env } from 'cloudflare:workers';
import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServerD1, getServerDb, hasD1, hasR2 } from '#lib/db/server.js';
import { hasAI } from '#lib/ai/server.js';
import { DEFAULT_MODEL_BY_PROVIDER, isAiChatProvider, isAiKeyProvider } from '#lib/ai/models.js';
import { getSiteAiSettings, saveSiteAiSettings } from '#lib/server/ai-chat/settings.js';
import { hasCloudflareEmailBinding, isEmailConfigured, sendTestEmail } from '#lib/server/email.js';
import {
	computeSetupStep,
	configuredSetupToken,
	hasAnyUser,
	isFirstRunCompleted,
	isSetupTokenAuthorized,
	markFirstRunCompleted,
	SETUP_TOKEN_COOKIE
} from '#lib/server/first-run.js';
import { readConnection, ResendConnectError, startConnect } from '#lib/server/resend-connect.js';
import { sendingDomain } from '#lib/server/resend-site.js';
import { isSiteInstance } from '#lib/server/site-loader.js';
import { parseSmtp, readSmtp, saveSmtp, type SmtpError } from '#lib/server/smtp.js';
import { isTwoFactorSatisfied } from '#lib/server/two-factor-guard.js';
import { m } from '#lib/paraglide/messages.js';

interface SessionUser {
	id?: unknown;
	email?: unknown;
	locale?: unknown;
	twoFactorEnabled?: boolean | null;
}

const SMTP_ERRORS: Record<SmtpError, () => string> = {
	host: m.smtp_err_host,
	port: m.smtp_err_port,
	port25: m.smtp_err_port25,
	security: m.common_invalid_request,
	username: m.smtp_err_username,
	from: m.smtp_err_from,
	password: m.smtp_err_password
};

function envRecord(): Record<string, unknown> {
	return env as unknown as Record<string, unknown>;
}

function readInstanceSecret(): string | null {
	const value = env.BETTER_AUTH_SECRET;
	return typeof value === 'string' && value.length >= 32 ? value : null;
}

async function resolveOwnerSite(userId: string) {
	if (!hasD1()) return null;
	const sites = await getServerDb()
		.getSites(userId)
		.catch(() => []);
	return sites[0] ?? null;
}

export const load: PageServerLoad = async ({ locals, url, cookies }) => {
	const authDb = env.AUTH_DB;
	const db = getServerD1();
	const rawEnv = envRecord();
	const hasUsers = await hasAnyUser(authDb);
	const expectedToken = configuredSetupToken(rawEnv);

	// Lien cliquable `/setup?token=...` : pose le cookie HttpOnly et nettoie immédiatement l'URL.
	const queryToken = url.searchParams.get('token');
	let tokenError = false;
	if (!hasUsers && expectedToken && queryToken !== null) {
		if (isSetupTokenAuthorized({ expected: expectedToken, provided: queryToken })) {
			cookies.set(SETUP_TOKEN_COOKIE, expectedToken, {
				path: '/',
				httpOnly: true,
				sameSite: 'lax',
				secure: url.protocol === 'https:',
				maxAge: 3600
			});
			throw redirect(303, '/setup');
		}
		tokenError = true;
	}

	const cookieToken = cookies.get(SETUP_TOKEN_COOKIE) ?? null;
	const tokenRequired = !hasUsers && Boolean(expectedToken);
	const tokenAuthorized = !hasUsers
		? isSetupTokenAuthorized({ expected: expectedToken, cookie: cookieToken })
		: true;

	const rawUser = locals.user as SessionUser | undefined;
	const user =
		rawUser && typeof rawUser.id === 'string'
			? {
					id: rawUser.id,
					email: typeof rawUser.email === 'string' ? rawUser.email : '',
					locale: typeof rawUser.locale === 'string' ? rawUser.locale : undefined,
					twoFactorEnabled: rawUser.twoFactorEnabled ?? null
				}
			: null;

	const twoFactorSatisfied = user
		? await isTwoFactorSatisfied(authDb, {
				id: user.id,
				twoFactorEnabled: user.twoFactorEnabled
			})
		: false;

	const site = user && twoFactorSatisfied ? await resolveOwnerSite(user.id) : null;
	const completed = db ? await isFirstRunCompleted(db) : false;
	const step = computeSetupStep({
		hasUsers,
		authed: Boolean(user),
		twoFactorSatisfied,
		siteId: site?.id ?? null,
		completed,
		requestedStep: url.searchParams.get('step')
	});

	const emailConfigured = await isEmailConfigured(rawEnv);
	const smtp = db && user && twoFactorSatisfied ? await readSmtp(db).catch(() => null) : null;
	const resendConnection = db && user && twoFactorSatisfied ? await readConnection(db).catch(() => null) : null;
	const plannedDomain =
		db && site && isSiteInstance() && !resendConnection?.domain
			? await sendingDomain(db, site.id, url.hostname).catch(() => null)
			: null;
	const aiSettings =
		db && site && user && twoFactorSatisfied ? await getSiteAiSettings(db, site.id).catch(() => null) : null;

	return {
		step,
		hasUsers,
		authed: Boolean(user),
		userEmail: user?.email ?? '',
		twoFactorSatisfied,
		tokenRequired,
		tokenAuthorized,
		tokenError,
		isSiteInstance: isSiteInstance(),
		site: site ? { id: site.id, name: site.name, slug: site.slug } : null,
		completed,
		env: {
			d1: hasD1(),
			r2: hasR2(),
			ai: hasAI(),
			cloudflareEmail: hasCloudflareEmailBinding(rawEnv)
		},
		email: {
			configured: emailConfigured,
			smtp,
			resendConnection,
			resendEnvKey: typeof rawEnv.RESEND_API_KEY === 'string' && rawEnv.RESEND_API_KEY.length > 0,
			cloudflareEmail: hasCloudflareEmailBinding(rawEnv),
			canResendConnect: isSiteInstance(),
			plannedDomain
		},
		ai: aiSettings,
		resendResult: url.searchParams.get('resend'),
		aiConnected: url.searchParams.get('aiConnected')
	};
};

export const actions: Actions = {
	unlockToken: async ({ request, cookies, url }) => {
		const rawEnv = envRecord();
		const expectedToken = configuredSetupToken(rawEnv);
		if (!expectedToken) return { unlocked: true };
		const form = await request.formData();
		const token = String(form.get('token') ?? '').trim();
		if (!isSetupTokenAuthorized({ expected: expectedToken, provided: token })) {
			return fail(403, { action: 'unlockToken', message: m.setup_err_token_invalid() });
		}
		cookies.set(SETUP_TOKEN_COOKIE, expectedToken, {
			path: '/',
			httpOnly: true,
			sameSite: 'lax',
			secure: url.protocol === 'https:',
			maxAge: 3600
		});
		return { unlocked: true };
	},

	resendConnect: async ({ locals, url }) => {
		const user = locals.user as SessionUser | undefined;
		if (!user || typeof user.id !== 'string') throw redirect(303, '/setup');
		if (!isSiteInstance()) return fail(400, { action: 'email', message: m.common_invalid_request() });
		const satisfied = await isTwoFactorSatisfied(env.AUTH_DB, {
			id: user.id,
			twoFactorEnabled: user.twoFactorEnabled
		});
		if (!satisfied) throw redirect(303, '/setup');
		const db = getServerD1();
		const secret = readInstanceSecret();
		if (!db) return fail(503, { action: 'email', message: m.common_db_unavailable() });
		if (!secret) return fail(500, { action: 'email', message: m.smtp_err_secret() });
		const site = await resolveOwnerSite(user.id);
		if (!site) throw redirect(303, '/setup');
		try {
			const authUrl = await startConnect(db, {
				origin: url.origin,
				siteId: site.id,
				userId: user.id,
				returnTo: '/setup?step=email'
			});
			throw redirect(303, authUrl);
		} catch (err) {
			if (err && typeof err === 'object' && 'status' in err && 'location' in err) throw err;
			const message = err instanceof ResendConnectError ? err.message : m.resend_err_callback();
			return fail(502, { action: 'email', message });
		}
	},

	saveSmtp: async ({ locals, request }) => {
		const user = locals.user as SessionUser | undefined;
		if (!user || typeof user.id !== 'string') throw redirect(303, '/setup');
		const satisfied = await isTwoFactorSatisfied(env.AUTH_DB, {
			id: user.id,
			twoFactorEnabled: user.twoFactorEnabled
		});
		if (!satisfied) throw redirect(303, '/setup');
		const db = getServerD1();
		const secret = readInstanceSecret();
		if (!db) return fail(503, { action: 'email', message: m.common_db_unavailable() });
		if (!secret) return fail(500, { action: 'email', message: m.smtp_err_secret() });

		const formData = await request.formData();
		const parsed = parseSmtp({
			host: formData.get('host'),
			port: formData.get('port'),
			security: formData.get('security'),
			username: formData.get('username'),
			password: formData.get('password'),
			fromEmail: formData.get('fromEmail'),
			fromName: formData.get('fromName')
		});
		if ('error' in parsed) {
			return fail(400, { action: 'email', message: SMTP_ERRORS[parsed.error]() });
		}
		const existing = await readSmtp(db);
		if (!parsed.password && !existing?.hasPassword) {
			return fail(400, { action: 'email', message: m.smtp_err_password() });
		}
		await saveSmtp(db, parsed.settings, parsed.password, secret);
		return { action: 'email', smtpSaved: true };
	},

	sendTestEmail: async ({ locals }) => {
		const user = locals.user as SessionUser | undefined;
		if (!user || typeof user.id !== 'string' || typeof user.email !== 'string' || !user.email) {
			throw redirect(303, '/setup');
		}
		const satisfied = await isTwoFactorSatisfied(env.AUTH_DB, {
			id: user.id,
			twoFactorEnabled: user.twoFactorEnabled
		});
		if (!satisfied) throw redirect(303, '/setup');
		try {
			await sendTestEmail({ to: user.email, locale: user.locale, env: envRecord() });
			if (env.AUTH_DB) {
				await env.AUTH_DB.prepare('UPDATE user SET emailVerified = 1 WHERE id = ?1').bind(user.id).run().catch(() => {});
			}
			return { action: 'email', testEmailSent: true, email: user.email };
		} catch (err) {
			return fail(502, {
				action: 'email',
				message: err instanceof Error ? err.message : m.smtp_test_failed()
			});
		}
	},

	saveAi: async ({ locals, request }) => {
		const user = locals.user as SessionUser | undefined;
		if (!user || typeof user.id !== 'string') throw redirect(303, '/setup');
		const satisfied = await isTwoFactorSatisfied(env.AUTH_DB, {
			id: user.id,
			twoFactorEnabled: user.twoFactorEnabled
		});
		if (!satisfied) throw redirect(303, '/setup');
		const db = getServerD1();
		const secret = readInstanceSecret();
		if (!db || !secret) return fail(503, { action: 'ai', message: m.aichat_err_unavailable() });
		const site = await resolveOwnerSite(user.id);
		if (!site) throw redirect(303, '/setup');

		const formData = await request.formData();
		const rawProvider = String(formData.get('provider') ?? '').trim();
		if (!isAiChatProvider(rawProvider)) {
			return fail(400, { action: 'ai', message: m.common_invalid_request() });
		}
		const apiKey = String(formData.get('apiKey') ?? '').trim();
		const requestedModel = String(formData.get('model') ?? '').trim() || DEFAULT_MODEL_BY_PROVIDER[rawProvider];
		if (isAiKeyProvider(rawProvider) && !apiKey) {
			return fail(400, { action: 'ai', message: m.common_invalid_request() });
		}
		await saveSiteAiSettings(
			db,
			site.id,
			{
				provider: rawProvider,
				model: requestedModel,
				apiKey,
				removeApiKey: false
			},
			secret
		);
		return { action: 'ai', aiSaved: true, provider: rawProvider };
	},

	finish: async ({ locals, cookies }) => {
		const user = locals.user as SessionUser | undefined;
		if (!user || typeof user.id !== 'string') throw redirect(303, '/setup');
		const satisfied = await isTwoFactorSatisfied(env.AUTH_DB, {
			id: user.id,
			twoFactorEnabled: user.twoFactorEnabled
		});
		if (!satisfied) throw redirect(303, '/setup');
		const db = getServerD1();
		if (db) {
			await markFirstRunCompleted(db).catch(() => {});
		}
		cookies.delete(SETUP_TOKEN_COOKIE, { path: '/' });
		const site = await resolveOwnerSite(user.id);
		if (isSiteInstance()) throw redirect(303, '/admin');
		throw redirect(303, site ? `/app/sites/${site.id}/editor` : '/app');
	}
};
