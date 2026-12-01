/**
 * LIGHTFRAME — Extensions favorites de chaque compte (table `extension_favorites`, migration 0020).
 */

import type { D1Like } from '#lib/db/d1-adapter.js';
import { m } from '#lib/paraglide/messages.js';
import { isCatalogId } from '#lib/extensions/catalog.js';

export async function listFavorites(db: D1Like, userId: string): Promise<string[]> {
	const { results } = await db
		.prepare('SELECT extension_id FROM extension_favorites WHERE user_id = ? ORDER BY created_at, extension_id')
		.bind(userId)
		.all<{ extension_id: string }>();
	return (results ?? []).map((row) => row.extension_id);
}

export async function setFavorite(db: D1Like, userId: string, extensionId: string, favorite: boolean): Promise<void> {
	if (!isCatalogId(extensionId)) throw new Error(m.common_invalid_request());
	const query = favorite
		? 'INSERT OR IGNORE INTO extension_favorites (user_id, extension_id) VALUES (?, ?)'
		: 'DELETE FROM extension_favorites WHERE user_id = ? AND extension_id = ?';
	await db.prepare(query).bind(userId, extensionId).run();
}
