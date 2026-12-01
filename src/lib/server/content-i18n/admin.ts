/**
 * LIGHTFRAME — Traductions dans l'administration : avancement, relecture, corrections à la main.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import { isValidMarked } from '#lib/content-i18n/rich.js';
import { textHash, type Segment } from '#lib/content-i18n/strings.js';
import { slugify } from '#lib/utils/slug.js';
import { loadSource } from './engine.js';
import { markReviewed, readSlugs, readTranslations, writeSlug, writeTranslations, type Owner, type OwnerType } from './store.js';

export interface OwnerSummary {
	type: OwnerType;
	id: string;
	label: string;
}

/** Contenus en ligne d'un site, dans l'ordre où on les relit. */
export async function listOwners(db: D1Like, siteId: string, siteName: string): Promise<OwnerSummary[]> {
	const [pages, posts, menus] = await Promise.all([
		db.prepare("SELECT id, title, slug FROM pages WHERE site_id = ?1 AND status = 'published' ORDER BY is_homepage DESC, title").bind(siteId).all<{ id: string; title: string; slug: string }>(),
		db.prepare("SELECT id, title FROM posts WHERE site_id = ?1 AND status = 'published' ORDER BY COALESCE(published_at, updated_at) DESC").bind(siteId).all<{ id: string; title: string }>(),
		db.prepare('SELECT id, name FROM menus WHERE site_id = ?1 ORDER BY name').bind(siteId).all<{ id: string; name: string }>()
	]);
	return [
		{ type: 'site', id: siteId, label: siteName },
		...(menus.results ?? []).map((row) => ({ type: 'menu' as const, id: row.id, label: row.name })),
		// Les gabarits (`_templates/…`) se traduisent comme les autres pages : ils portent les textes des fiches.
		...(pages.results ?? []).map((row) => ({ type: 'page' as const, id: row.id, label: row.title || row.slug })),
		...(posts.results ?? []).map((row) => ({ type: 'post' as const, id: row.id, label: row.title }))
	];
}

export interface LangProgress {
	total: number;
	/** Textes dont la traduction correspond à l'original actuel. */
	current: number;
	/** Parmi eux, relus ou saisis à la main. */
	reviewed: number;
	/** Traductions humaines dont l'original a changé depuis. */
	outdated: number;
}

export async function ownerProgress(db: D1Like, owner: Owner, langs: string[]): Promise<{ segments: Segment[]; progress: Record<string, LangProgress> } | null> {
	const source = await loadSource(db, owner);
	if (!source || source.siteId !== owner.siteId) return null;
	const progress: Record<string, LangProgress> = {};
	for (const lang of langs) {
		const map = await readTranslations(db, owner, lang);
		const entry: LangProgress = { total: source.segments.length, current: 0, reviewed: 0, outdated: 0 };
		for (const segment of source.segments) {
			const found = map.get(segment.key);
			if (!found) continue;
			const fresh = found.sourceHash === textHash(segment.text);
			if (fresh) {
				entry.current += 1;
				if (found.reviewed) entry.reviewed += 1;
			} else if (found.origin === 'human') {
				entry.outdated += 1;
			}
		}
		progress[lang] = entry;
	}
	return { segments: source.segments, progress };
}

export type RowState = 'missing' | 'machine' | 'reviewed' | 'human' | 'outdated';

export interface DetailRow {
	key: string;
	text: string;
	format: Segment['format'];
	value: string;
	state: RowState;
}

export interface OwnerDetail {
	rows: DetailRow[];
	/** Pages et articles : adresse d'origine et adresse dans la langue relue. */
	slug: { original: string; translated: string } | null;
}

export async function ownerDetail(db: D1Like, owner: Owner, lang: string): Promise<OwnerDetail | null> {
	const source = await loadSource(db, owner);
	if (!source || source.siteId !== owner.siteId) return null;
	const map = await readTranslations(db, owner, lang);
	const rows = source.segments.map((segment): DetailRow => {
		const found = map.get(segment.key);
		if (!found) return { key: segment.key, text: segment.text, format: segment.format, value: '', state: 'missing' };
		const fresh = found.sourceHash === textHash(segment.text);
		const state: RowState = !fresh ? (found.origin === 'human' ? 'outdated' : 'missing') : found.origin === 'human' ? 'human' : found.reviewed ? 'reviewed' : 'machine';
		return { key: segment.key, text: segment.text, format: segment.format, value: found.value, state };
	});
	let slug: OwnerDetail['slug'] = null;
	if (source.slug && !source.slug.isHomepage && (owner.type === 'page' || owner.type === 'post')) {
		const translated = (await readSlugs(db, owner.siteId, owner.type, lang)).get(owner.id) ?? '';
		slug = { original: source.slug.slug.replace(/^\/+|\/+$/g, ''), translated };
	}
	return { rows, slug };
}

export class TranslationEditError extends Error {
	constructor(readonly code: 'unknown_text' | 'marks' | 'slug_invalid' | 'slug_taken') {
		super(`Traduction refusée : ${code}`);
	}
}

/**
 * Enregistre des traductions saisies à la main. Elles ne seront plus jamais réécrites par la
 * machine. Une valeur vide rend le texte à la machine.
 */
export async function saveHumanTranslations(db: D1Like, owner: Owner, lang: string, values: Record<string, string>): Promise<void> {
	const source = await loadSource(db, owner);
	if (!source || source.siteId !== owner.siteId) throw new TranslationEditError('unknown_text');
	const byKey = new Map(source.segments.map((segment) => [segment.key, segment]));
	const writes = [];
	const forgotten: string[] = [];
	for (const [key, raw] of Object.entries(values)) {
		const segment = byKey.get(key);
		if (!segment) throw new TranslationEditError('unknown_text');
		const value = raw.replace(/\r\n?/g, '\n').trim();
		if (!value) {
			forgotten.push(key);
			continue;
		}
		if (segment.format === 'marked' && !isValidMarked(segment.text, value)) throw new TranslationEditError('marks');
		writes.push({ key, value, sourceHash: textHash(segment.text), origin: 'human' as const, reviewed: true });
	}
	for (const key of forgotten) {
		await db
			.prepare('DELETE FROM content_translations WHERE site_id = ?1 AND owner_type = ?2 AND owner_id = ?3 AND lang = ?4 AND key = ?5')
			.bind(owner.siteId, owner.type, owner.id, lang, key)
			.run();
	}
	await writeTranslations(db, owner, lang, writes);
}

/** Valide les traductions de la machine telles quelles : elles sont relues. */
export async function approveAll(db: D1Like, owner: Owner, lang: string): Promise<void> {
	const source = await loadSource(db, owner);
	if (!source || source.siteId !== owner.siteId) throw new TranslationEditError('unknown_text');
	const map = await readTranslations(db, owner, lang);
	const keys = source.segments.filter((segment) => map.get(segment.key)?.sourceHash === textHash(segment.text)).map((segment) => segment.key);
	await markReviewed(db, owner, lang, keys);
}

/** Adresse choisie à la main pour une page ou un article dans une langue. */
export async function saveHumanSlug(db: D1Like, owner: Owner & { type: 'page' | 'post' }, lang: string, raw: string): Promise<void> {
	const parts = raw.split('/').map((part) => slugify(part)).filter(Boolean);
	if (parts.length === 0) throw new TranslationEditError('slug_invalid');
	if (owner.type === 'post' && parts.length > 1) throw new TranslationEditError('slug_invalid');
	try {
		await writeSlug(db, owner, lang, parts.join('/'), 'human');
	} catch (cause) {
		if (cause instanceof Error && cause.message === 'slug_taken') throw new TranslationEditError('slug_taken');
		throw cause;
	}
}
