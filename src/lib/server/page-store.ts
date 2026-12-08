/**
 * LIGHTFRAME — Pages publiques rangées dans la base du site (tables `page_cache` et `page_cache_state`).
 *
 * Une page n'est servie que si elle a été rangée sous le numéro de version du contenu en cours.
 * Ce numéro est lu avant le rendu et rangé avec la page : un contenu modifié pendant le rendu
 * laisse donc une page que personne ne relira.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';

/** Une ligne D1 ne dépasse pas 2 Mo : une page plus lourde que cette limite n'est pas rangée. */
export const MAX_STORED_BYTES = 1_500_000;

export type StoredHeaders = Array<[name: string, value: string]>;

export interface StoredPage {
	headers: StoredHeaders;
	body: string;
}

export interface StoredLookup {
	/** Numéro de version du contenu au moment de la lecture. */
	generation: number;
	page: StoredPage | null;
}

export interface StoredLookupWithExpiry extends StoredLookup {
	expiresAt: number | null;
}

type LookupRow = { generation: number; headers: string | null; body: string | null; expires_at: number | null };

/** Page rangée sous la version en cours et non périmée, avec son échéance réelle en base. */
export async function readStoredPageWithExpiry(db: D1Like, key: string, now: number): Promise<StoredLookupWithExpiry> {
	const row = await db
		.prepare(
			`SELECT s.generation AS generation, c.headers AS headers, c.body AS body, c.expires_at AS expires_at
			 FROM page_cache_state s
			 LEFT JOIN page_cache c ON c.cache_key = ? AND c.generation = s.generation AND c.expires_at > ?
			 WHERE s.id = 1`
		)
		.bind(key, now)
		.first<LookupRow>();
	if (!row) throw new Error('page_cache_state est vide : la migration 0054 n’a pas été appliquée en entier');
	if (row.headers === null || row.body === null) return { generation: row.generation, page: null, expiresAt: null };
	return {
		generation: row.generation,
		page: { headers: JSON.parse(row.headers) as StoredHeaders, body: row.body },
		expiresAt: row.expires_at
	};
}

/** Page rangée sous la version en cours et non périmée, avec cette version. */
export async function readStoredPage(db: D1Like, key: string, now: number): Promise<StoredLookup> {
	const { generation, page } = await readStoredPageWithExpiry(db, key, now);
	return { generation, page };
}

export interface PageToStore extends StoredPage {
	key: string;
	generation: number;
	expiresAt: number;
}

/**
 * Range une page. Faux si elle est trop lourde pour une ligne. Une page rendue sous une version
 * plus ancienne ne remplace jamais celle d'une version plus récente.
 */
export async function writeStoredPage(db: D1Like, page: PageToStore): Promise<boolean> {
	const headers = JSON.stringify(page.headers);
	if (new TextEncoder().encode(page.body).byteLength + headers.length > MAX_STORED_BYTES) return false;
	await db
		.prepare(
			`INSERT INTO page_cache (cache_key, generation, headers, body, expires_at) VALUES (?, ?, ?, ?, ?)
			 ON CONFLICT (cache_key) DO UPDATE SET
			   generation = excluded.generation, headers = excluded.headers, body = excluded.body, expires_at = excluded.expires_at
			 WHERE excluded.generation >= page_cache.generation`
		)
		.bind(page.key, page.generation, headers, page.body, page.expiresAt)
		.run();
	return true;
}

/** Passe à la version suivante du contenu : toutes les pages rangées cessent d'être servies. */
export async function expireStoredPages(db: D1Like): Promise<void> {
	await db.prepare('UPDATE page_cache_state SET generation = generation + 1 WHERE id = 1').run();
}

/** Supprime les pages périmées ou rangées sous une ancienne version (ménage périodique). */
export async function sweepStoredPages(db: D1Like, now: number): Promise<void> {
	await db
		.prepare('DELETE FROM page_cache WHERE expires_at <= ? OR generation <> (SELECT generation FROM page_cache_state WHERE id = 1)')
		.bind(now)
		.run();
}
