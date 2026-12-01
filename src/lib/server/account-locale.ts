import { error, fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages.js';
import { cookieMaxAge, cookieName, isLocale } from '#lib/paraglide/runtime.js';
import { securityDb } from './security/events.js';

/**
 * Action « langue de l'interface » : enregistrée sur le compte (tous les appareils) et dans le cookie
 * lu par le navigateur, puis la page est rechargée pour s'afficher dans la langue choisie.
 */
export async function saveAccountLocale(event: RequestEvent) {
	const user = event.locals.user as { id?: unknown } | undefined;
	if (!user || typeof user.id !== 'string') error(401);
	const value = (await event.request.formData()).get('locale');
	if (typeof value !== 'string' || !isLocale(value)) return fail(400, { localeError: m.lang_invalid() });
	const db = securityDb();
	if (!db) return fail(503, { localeError: m.lang_unavailable() });
	await db
		.prepare('UPDATE user SET locale = ?, updatedAt = ? WHERE id = ?')
		.bind(value, new Date().toISOString(), user.id)
		.run();
	event.cookies.set(cookieName, value, {
		path: '/',
		maxAge: cookieMaxAge,
		httpOnly: false,
		sameSite: 'lax',
		secure: event.url.protocol === 'https:'
	});
	redirect(303, event.url.pathname);
}
