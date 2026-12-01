/**
 * LIGHTFRAME — Contenu multilingue : lecture et écriture des traductions.
 *
 * Toute lecture filtre par site : une ligne d'un autre site, même rattachée par erreur au même
 * contenu, n'est jamais servie.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import type { Translation, TranslationLookup } from '#lib/content-i18n/strings.js';

export type OwnerType = 'page' | 'post' | 'menu' | 'site';
export type Origin = 'machine' | 'human';

export interface StoredTranslation extends Translation {
	key: string;
	origin: Origin;
	reviewed: boolean;
}

type TranslationRow = { key: string; value: string; source_hash: string; origin: Origin; reviewed: number };

export interface Owner {
	siteId: string;
	type: OwnerType;
	id: string;
}

export async function readTranslations(db: D1Like, owner: Owner, lang: string): Promise<Map<string, StoredTranslation>> {
	const { results } = await db
		.prepare(
			`SELECT key, value, source_hash, origin, reviewed FROM content_translations
			WHERE site_id = ?1 AND owner_type = ?2 AND owner_id = ?3 AND lang = ?4`
		)
		.bind(owner.siteId, owner.type, owner.id, lang)
		.all<TranslationRow>();
	return new Map(
		(results ?? []).map((row) => [
			row.key,
			{ key: row.key, value: row.value, sourceHash: row.source_hash, origin: row.origin, reviewed: row.reviewed === 1 }
		])
	);
}

/** Traductions de plusieurs contenus d'un site dans une langue, en une lecture (menus d'une page). */
export async function readManyTranslations(
	db: D1Like,
	siteId: string,
	type: OwnerType,
	ids: string[],
	lang: string
): Promise<Map<string, Map<string, StoredTranslation>>> {
	const found = new Map<string, Map<string, StoredTranslation>>();
	if (ids.length === 0) return found;
	const marks = ids.map((_, index) => `?${index + 4}`).join(', ');
	const { results } = await db
		.prepare(
			`SELECT owner_id, key, value, source_hash, origin, reviewed FROM content_translations
			WHERE site_id = ?1 AND owner_type = ?2 AND lang = ?3 AND owner_id IN (${marks})`
		)
		.bind(siteId, type, lang, ...ids)
		.all<TranslationRow & { owner_id: string }>();
	for (const row of results ?? []) {
		const map = found.get(row.owner_id) ?? new Map<string, StoredTranslation>();
		map.set(row.key, { key: row.key, value: row.value, sourceHash: row.source_hash, origin: row.origin, reviewed: row.reviewed === 1 });
		found.set(row.owner_id, map);
	}
	return found;
}

export const lookupOf = (map: Map<string, Translation> | undefined): TranslationLookup => (key) => map?.get(key);

export interface TranslationWrite {
	key: string;
	value: string;
	sourceHash: string;
	origin: Origin;
	reviewed: boolean;
}

/**
 * Écrit des traductions. Une traduction de la machine ne remplace jamais un texte saisi par une
 * personne : la ligne humaine reste telle quelle.
 */
export async function writeTranslations(db: D1Like, owner: Owner, lang: string, writes: TranslationWrite[], now = new Date()): Promise<void> {
	const stamp = now.toISOString();
	for (const write of writes) {
		await db
			.prepare(
				`INSERT INTO content_translations (site_id, owner_type, owner_id, lang, key, value, source_hash, origin, reviewed, updated_at)
				VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
				ON CONFLICT (owner_type, owner_id, lang, key) DO UPDATE SET
					value = excluded.value, source_hash = excluded.source_hash, origin = excluded.origin,
					reviewed = excluded.reviewed, updated_at = excluded.updated_at
				WHERE content_translations.site_id = excluded.site_id
					AND (excluded.origin = 'human' OR content_translations.origin = 'machine')`
			)
			.bind(owner.siteId, owner.type, owner.id, lang, write.key, write.value, write.sourceHash, write.origin, write.reviewed ? 1 : 0, stamp)
			.run();
	}
}

/** Rend une traduction à la machine : elle sera refaite au prochain passage. */
export async function forgetTranslation(db: D1Like, owner: Owner, lang: string, key: string): Promise<void> {
	await db
		.prepare('DELETE FROM content_translations WHERE site_id = ?1 AND owner_type = ?2 AND owner_id = ?3 AND lang = ?4 AND key = ?5')
		.bind(owner.siteId, owner.type, owner.id, lang, key)
		.run();
}

export async function markReviewed(db: D1Like, owner: Owner, lang: string, keys: string[]): Promise<void> {
	for (const key of keys) {
		await db
			.prepare('UPDATE content_translations SET reviewed = 1 WHERE site_id = ?1 AND owner_type = ?2 AND owner_id = ?3 AND lang = ?4 AND key = ?5')
			.bind(owner.siteId, owner.type, owner.id, lang, key)
			.run();
	}
}

/** Retire les traductions d'un contenu supprimé, ou les textes qui n'existent plus dans l'original. */
export async function pruneTranslations(db: D1Like, owner: Owner, keep?: Set<string>): Promise<void> {
	if (!keep) {
		await db
			.prepare('DELETE FROM content_translations WHERE site_id = ?1 AND owner_type = ?2 AND owner_id = ?3')
			.bind(owner.siteId, owner.type, owner.id)
			.run();
		await db.prepare('DELETE FROM translation_slugs WHERE site_id = ?1 AND owner_type = ?2 AND owner_id = ?3').bind(owner.siteId, owner.type, owner.id).run();
		return;
	}
	const { results } = await db
		.prepare('SELECT DISTINCT key FROM content_translations WHERE site_id = ?1 AND owner_type = ?2 AND owner_id = ?3')
		.bind(owner.siteId, owner.type, owner.id)
		.all<{ key: string }>();
	for (const row of results ?? []) {
		if (keep.has(row.key)) continue;
		await db
			.prepare('DELETE FROM content_translations WHERE site_id = ?1 AND owner_type = ?2 AND owner_id = ?3 AND key = ?4')
			.bind(owner.siteId, owner.type, owner.id, row.key)
			.run();
	}
}

// ---------- Adresses traduites ----------

export type SlugOwner = Owner & { type: 'page' | 'post' };

export async function readSlugs(db: D1Like, siteId: string, type: 'page' | 'post', lang: string): Promise<Map<string, string>> {
	const { results } = await db
		.prepare('SELECT owner_id, slug FROM translation_slugs WHERE site_id = ?1 AND owner_type = ?2 AND lang = ?3')
		.bind(siteId, type, lang)
		.all<{ owner_id: string; slug: string }>();
	return new Map((results ?? []).map((row) => [row.owner_id, row.slug]));
}

/** Contenu d'un site dont l'adresse traduite est `slug` dans cette langue. */
export async function ownerOfSlug(db: D1Like, siteId: string, type: 'page' | 'post', lang: string, slug: string): Promise<string | null> {
	const row = await db
		.prepare('SELECT owner_id FROM translation_slugs WHERE site_id = ?1 AND owner_type = ?2 AND lang = ?3 AND slug = ?4')
		.bind(siteId, type, lang, slug)
		.first<{ owner_id: string }>();
	return row?.owner_id ?? null;
}

export class SlugTakenError extends Error {
	constructor() {
		super('slug_taken');
	}
}

/**
 * Pose l'adresse d'un contenu dans une langue. Une adresse proposée par la machine ne remplace pas
 * celle choisie par une personne ; une adresse déjà prise par un autre contenu est refusée.
 */
export async function writeSlug(db: D1Like, owner: SlugOwner, lang: string, slug: string, origin: Origin, now = new Date()): Promise<boolean> {
	const taken = await db
		.prepare('SELECT owner_id FROM translation_slugs WHERE site_id = ?1 AND owner_type = ?2 AND lang = ?3 AND slug = ?4 AND owner_id <> ?5')
		.bind(owner.siteId, owner.type, lang, slug, owner.id)
		.first<{ owner_id: string }>();
	if (taken) {
		if (origin === 'human') throw new SlugTakenError();
		return false;
	}
	const result = await db
		.prepare(
			`INSERT INTO translation_slugs (site_id, owner_type, owner_id, lang, slug, origin, updated_at)
			VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
			ON CONFLICT (owner_type, owner_id, lang) DO UPDATE SET slug = excluded.slug, origin = excluded.origin, updated_at = excluded.updated_at
			WHERE translation_slugs.site_id = excluded.site_id AND (excluded.origin = 'human' OR translation_slugs.origin = 'machine')`
		)
		.bind(owner.siteId, owner.type, owner.id, lang, slug, origin, now.toISOString())
		.run();
	return changed(result) > 0;
}

function changed(result: unknown): number {
	const outcome = result as { meta?: { changes?: unknown }; changes?: unknown } | null;
	return Number(outcome?.meta?.changes ?? outcome?.changes ?? 0);
}

// ---------- File de traduction ----------

/** Demande la traduction d'un contenu publié ; sans effet si le site n'a pas de langue secondaire. */
export async function enqueue(db: D1Like, owner: Owner, now = new Date()): Promise<void> {
	await db
		.prepare(
			`INSERT INTO translation_queue (site_id, owner_type, owner_id, queued_at) VALUES (?1, ?2, ?3, ?4)
			ON CONFLICT (owner_type, owner_id) DO UPDATE SET queued_at = excluded.queued_at, attempts = 0, last_error = NULL`
		)
		.bind(owner.siteId, owner.type, owner.id, now.toISOString())
		.run();
}

export interface QueueEntry extends Owner {
	queuedAt: string;
	attempts: number;
	lastError: string | null;
}

export async function listQueue(db: D1Like, siteId?: string, limit = 50): Promise<QueueEntry[]> {
	const where = siteId ? 'WHERE site_id = ?2' : '';
	const { results } = await db
		.prepare(`SELECT site_id, owner_type, owner_id, queued_at, attempts, last_error FROM translation_queue ${where} ORDER BY queued_at LIMIT ?1`)
		.bind(...(siteId ? [limit, siteId] : [limit]))
		.all<{ site_id: string; owner_type: OwnerType; owner_id: string; queued_at: string; attempts: number; last_error: string | null }>();
	return (results ?? []).map((row) => ({
		siteId: row.site_id,
		type: row.owner_type,
		id: row.owner_id,
		queuedAt: row.queued_at,
		attempts: row.attempts,
		lastError: row.last_error
	}));
}

/** Retire un contenu de la file, s'il n'a pas été remis en file entre-temps. */
export async function dequeue(db: D1Like, owner: Owner, queuedAt: string): Promise<void> {
	await db
		.prepare('DELETE FROM translation_queue WHERE owner_type = ?1 AND owner_id = ?2 AND queued_at = ?3')
		.bind(owner.type, owner.id, queuedAt)
		.run();
}

export async function noteQueueError(db: D1Like, owner: Owner, error: string): Promise<void> {
	await db
		.prepare('UPDATE translation_queue SET attempts = attempts + 1, last_error = ?3 WHERE owner_type = ?1 AND owner_id = ?2')
		.bind(owner.type, owner.id, error)
		.run();
}

// ---------- Consommation ----------

export async function usageOf(db: D1Like, scope: string, period: string): Promise<number> {
	const row = await db.prepare('SELECT units FROM translation_usage WHERE scope = ?1 AND period = ?2').bind(scope, period).first<{ units: number }>();
	return row?.units ?? 0;
}

export async function addUsage(db: D1Like, scope: string, period: string, units: number): Promise<void> {
	await db
		.prepare(
			`INSERT INTO translation_usage (scope, period, units) VALUES (?1, ?2, ?3)
			ON CONFLICT (scope, period) DO UPDATE SET units = units + excluded.units`
		)
		.bind(scope, period, units)
		.run();
}
