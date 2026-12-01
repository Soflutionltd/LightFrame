/**
 * LIGHTFRAME - Préférences du compte connecté
 * GET /api/preferences                  → préférences
 * PUT /api/preferences { key, value }   → enregistre une préférence
 */
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { isPreferenceKey, normalizePreference, readPreferences, writePreference } from '#lib/server/user-preferences.js';
import { m } from '#lib/paraglide/messages.js';

function userIdOf(locals: App.Locals): string {
	const id = (locals.user as { id?: unknown } | undefined)?.id;
	if (typeof id !== 'string' || !id) throw error(401, m.api_unauthenticated());
	return id;
}

export const GET: RequestHandler = async ({ locals }) => {
	const userId = userIdOf(locals);
	const db = getServerD1();
	if (!db) throw error(503, m.common_db_unavailable());
	return Response.json(await readPreferences(db, userId), { headers: { 'cache-control': 'private, no-store' } });
};

export const PUT: RequestHandler = async ({ locals, request }) => {
	const userId = userIdOf(locals);
	const db = getServerD1();
	if (!db) throw error(503, m.common_db_unavailable());
	const body = (await request.json().catch(() => null)) as { key?: unknown; value?: unknown } | null;
	if (!body || !isPreferenceKey(body.key)) throw error(400, m.common_invalid_request());
	const value = normalizePreference(body.key, body.value);
	if (value === null) throw error(400, m.common_invalid_request());
	await writePreference(db, userId, body.key, value);
	return Response.json(await readPreferences(db, userId));
};
