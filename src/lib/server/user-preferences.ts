/**
 * LIGHTFRAME — Préférences d'un compte, gardées dans la base du contenu (table user_preferences).
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import { DEFAULT_PREFERENCES, parseSeenVersion, parseSidebar, type UserPreferences } from '#lib/utils/user-preferences.js';

export const PREFERENCE_KEYS = ['sidebar', 'optimizeImages', 'whatsNewSeen'] as const;
export type PreferenceKey = (typeof PREFERENCE_KEYS)[number];

export function isPreferenceKey(value: unknown): value is PreferenceKey {
	return PREFERENCE_KEYS.includes(value as PreferenceKey);
}

export async function readPreferences(db: D1Like, userId: string): Promise<UserPreferences> {
	const { results } = await db
		.prepare('SELECT key, value FROM user_preferences WHERE user_id = ?1')
		.bind(userId)
		.all<{ key: string; value: string }>();
	const stored = new Map((results ?? []).map((row) => [row.key, row.value]));
	const sidebar = stored.get('sidebar');
	const optimize = stored.get('optimizeImages');
	return {
		sidebar: sidebar ? parseSidebar(JSON.parse(sidebar)) : DEFAULT_PREFERENCES.sidebar,
		optimizeImages: optimize === undefined ? DEFAULT_PREFERENCES.optimizeImages : optimize === 'true',
		whatsNewSeen: parseSeenVersion(stored.get('whatsNewSeen'))
	};
}

/** Valeur validée prête à être gardée, ou null si elle ne convient pas à la clé. */
export function normalizePreference(key: PreferenceKey, value: unknown): string | null {
	if (key === 'sidebar') return JSON.stringify(parseSidebar(value));
	if (key === 'whatsNewSeen') return parseSeenVersion(value);
	return typeof value === 'boolean' ? String(value) : null;
}

export async function writePreference(db: D1Like, userId: string, key: PreferenceKey, value: string): Promise<void> {
	await db
		.prepare(
			`INSERT INTO user_preferences (user_id, key, value, updated_at) VALUES (?1, ?2, ?3, ?4)
			 ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
		)
		.bind(userId, key, value, new Date().toISOString())
		.run();
}
