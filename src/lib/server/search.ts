/**
 * LIGHTFRAME — Recherche sur le site public.
 *
 * Cherche dans les pages publiées et les articles en ligne, dans la langue servie : un texte
 * traduit est cherché dans sa traduction, un texte sans traduction dans sa langue d'origine,
 * comme il s'affiche. Tous les mots doivent être présents ; casse et accents sont ignorés.
 *
 * Pas d'index plein texte (FTS5) : la table virtuelle empêcherait l'export de la base D1 par
 * Cloudflare. Les pages sont lues en une fois (un site en compte quelques centaines au plus) ;
 * les articles sont d'abord présélectionnés en SQL sur le mot le plus long.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import { blockSegments, pick, translateField } from '#lib/content-i18n/strings.js';
import type { Block } from '#lib/types/index.js';
import { postUrlPath } from '#lib/utils/blog.js';
import type { SearchResult, SearchView } from '#lib/utils/search.js';
import { formatSiteDate, type ResolvedSiteSettings } from '#lib/utils/site-settings.js';
import { LIVE_POST } from './blog.js';
import type { Linker } from './content-i18n/public.js';
import { lookupOf, readManyTranslations, type OwnerType, type StoredTranslation } from './content-i18n/store.js';

export const QUERY_MAX = 100;
const TERMS_MAX = 6;
const RESULTS_MAX = 30;
const PAGES_MAX = 500;
const POST_CANDIDATES = 200;
/** Paramètres par requête D1 : 100 au plus. */
const CHUNK = 90;
const SNIPPET = 180;


/** Minuscules, sans accents ; chaque caractère garde sa position pour découper l'extrait. */
function fold(text: string): { folded: string; positions: number[] } {
	let folded = '';
	const positions: number[] = [];
	for (let index = 0; index < text.length; index += 1) {
		const plain = text[index].normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
		for (const char of plain) {
			folded += char;
			positions.push(index);
		}
	}
	return { folded, positions };
}

const foldText = (text: string) => fold(text).folded;

/** Mots cherchés : deux lettres au moins, six au plus. */
export function searchTerms(query: string): string[] {
	const terms = foldText(query)
		.split(/[^\p{L}\p{N}]+/u)
		.filter((term) => term.length >= 2);
	return [...new Set(terms)].slice(0, TERMS_MAX);
}

/** Texte lisible : sans balises, repères de mise en forme ni espaces en trop. */
function plain(text: string): string {
	return text
		.replace(/<\/?\d+>|<br\s*\/?>/g, ' ')
		.replace(/<[^>]+>/g, ' ')
		.replace(/&nbsp;/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

/** Extrait autour du premier mot trouvé. */
export function snippetOf(text: string, terms: string[]): string {
	const clean = plain(text);
	const { folded, positions } = fold(clean);
	const hits = terms.map((term) => folded.indexOf(term)).filter((at) => at >= 0);
	if (hits.length === 0) return clean.length > SNIPPET ? `${clean.slice(0, SNIPPET).trimEnd()}…` : clean;
	const at = positions[Math.min(...hits)];
	const start = Math.max(0, at - Math.floor(SNIPPET / 3));
	const end = Math.min(clean.length, start + SNIPPET);
	return `${start > 0 ? '…' : ''}${clean.slice(start, end).trim()}${end < clean.length ? '…' : ''}`;
}

/** Score d'un contenu : 0 s'il manque un mot, plus haut quand les mots sont dans le titre. */
function score(title: string, body: string, terms: string[]): number {
	const inTitle = foldText(title);
	const inBody = foldText(body);
	let total = 0;
	for (const term of terms) {
		if (inTitle.includes(term)) total += 3;
		else if (inBody.includes(term)) total += 1;
		else return 0;
	}
	return total;
}

const escapeLike = (term: string) => term.replace(/[\\%_]/g, (char) => `\\${char}`);

/**
 * Motif SQL qui trouve aussi les formes accentuées d'un mot : SQLite ne sait pas ignorer les
 * accents, chaque lettre qui peut en porter devient un joker (`ete` → `_t_`, trouve « été »).
 */
const accentPattern = (term: string) => [...term].map((char) => (/[aeiouycn]/.test(char) ? '_' : escapeLike(char))).join('');

async function translationsOf(
	db: D1Like,
	siteId: string,
	type: OwnerType,
	ids: string[],
	lang: string
): Promise<Map<string, Map<string, StoredTranslation>>> {
	const found = new Map<string, Map<string, StoredTranslation>>();
	for (let start = 0; start < ids.length; start += CHUNK) {
		for (const [id, map] of await readManyTranslations(db, siteId, type, ids.slice(start, start + CHUNK), lang)) found.set(id, map);
	}
	return found;
}

export interface SearchContext {
	db: D1Like;
	siteId: string;
	/** Langue servie et son lien vers les adresses traduites ; null dans la langue principale. */
	secondary: { lang: string; linker: Linker } | null;
	settings: Pick<ResolvedSiteSettings, 'language' | 'timezone' | 'dateStyle'>;
}

interface Found extends SearchResult {
	score: number;
	order: number;
}

async function searchPages(ctx: SearchContext, terms: string[]): Promise<Found[]> {
	const { results } = await ctx.db
		.prepare(
			`SELECT id, title, slug, is_homepage, published_content, seo FROM pages
			 WHERE site_id = ?1 AND status = 'published' AND published_content IS NOT NULL
			   AND slug NOT LIKE '\\_%' ESCAPE '\\' AND slug NOT LIKE '/\\_%' ESCAPE '\\'
			 ORDER BY is_homepage DESC, title LIMIT ?2`
		)
		.bind(ctx.siteId, PAGES_MAX)
		.all<{ id: string; title: string; slug: string; is_homepage: number; published_content: string; seo: string | null }>();
	const pages = (results ?? []).filter((page) => {
		const seo = JSON.parse(page.seo || '{}') as { noindex?: boolean };
		return !seo.noindex;
	});
	const translated = ctx.secondary ? await translationsOf(ctx.db, ctx.siteId, 'page', pages.map((page) => page.id), ctx.secondary.lang) : null;
	const found: Found[] = [];
	pages.forEach((page, order) => {
		const lookup = lookupOf(translated?.get(page.id));
		const blocks = (JSON.parse(page.published_content) as { blocks?: Block[] }).blocks ?? [];
		const body = blockSegments(blocks)
			.map((segment) => (translated ? (pick(segment, lookup) ?? segment.text) : segment.text))
			.join(' \n ');
		const title = translated ? (translateField('title', page.title, lookup) ?? page.title) : page.title;
		const points = score(title, body, terms);
		if (points === 0) return;
		const path = page.is_homepage ? '/' : `/${page.slug.replace(/^\/+|\/+$/g, '')}`;
		found.push({
			kind: 'page',
			title,
			url: ctx.secondary ? ctx.secondary.linker.href(path) : path,
			snippet: snippetOf(body, terms),
			dateLabel: '',
			score: points,
			order
		});
	});
	return found;
}

async function searchPosts(ctx: SearchContext, terms: string[]): Promise<Found[]> {
	// Présélection sur le mot le plus long, dans l'original et, en langue secondaire, dans les traductions.
	// Les articles où le mot figure tel que saisi passent avant ceux trouvés par le motif accentué.
	const longest = [...terms].sort((a, b) => b.length - a.length)[0];
	const like = `%${escapeLike(longest)}%`;
	const loose = `%${accentPattern(longest)}%`;
	const columns = (pattern: string) =>
		`(title LIKE ${pattern} ESCAPE '\\' OR excerpt LIKE ${pattern} ESCAPE '\\' OR content LIKE ${pattern} ESCAPE '\\')`;
	const { results: originals } = await ctx.db
		.prepare(
			`SELECT id FROM posts WHERE site_id = ?1 AND ${LIVE_POST} AND ${columns('?3')}
			 ORDER BY ${columns('?2')} DESC, COALESCE(published_at, updated_at) DESC LIMIT ?4`
		)
		.bind(ctx.siteId, like, loose, POST_CANDIDATES)
		.all<{ id: string }>();
	const ids = new Set((originals ?? []).map((row) => row.id));
	if (ctx.secondary) {
		const { results: translatedHits } = await ctx.db
			.prepare(
				`SELECT owner_id AS id FROM content_translations
				 WHERE site_id = ?1 AND owner_type = 'post' AND lang = ?2 AND value LIKE ?4 ESCAPE '\\'
				 GROUP BY owner_id ORDER BY MAX(value LIKE ?3 ESCAPE '\\') DESC LIMIT ?5`
			)
			.bind(ctx.siteId, ctx.secondary.lang, like, loose, POST_CANDIDATES)
			.all<{ id: string }>();
		for (const row of translatedHits ?? []) ids.add(row.id);
	}
	if (ids.size === 0) return [];

	const candidates = [...ids].slice(0, POST_CANDIDATES);
	const rows: Array<{ id: string; title: string; slug: string; excerpt: string; content: string; published_at: string | null; updated_at: string }> = [];
	for (let start = 0; start < candidates.length; start += CHUNK) {
		const part = candidates.slice(start, start + CHUNK);
		const marks = part.map((_, index) => `?${index + 2}`).join(', ');
		const { results } = await ctx.db
			.prepare(
				`SELECT id, title, slug, excerpt, substr(content, 1, 20000) AS content, published_at, updated_at FROM posts
				 WHERE site_id = ?1 AND ${LIVE_POST} AND id IN (${marks})`
			)
			.bind(ctx.siteId, ...part)
			.all<(typeof rows)[number]>();
		rows.push(...(results ?? []));
	}
	const translated = ctx.secondary ? await translationsOf(ctx.db, ctx.siteId, 'post', rows.map((row) => row.id), ctx.secondary.lang) : null;
	const found: Found[] = [];
	for (const row of rows) {
		const map = translated?.get(row.id);
		const lookup = lookupOf(map);
		const title = map ? (translateField('title', row.title, lookup) ?? row.title) : row.title;
		const excerpt = map ? (translateField('excerpt', row.excerpt, lookup) ?? row.excerpt) : row.excerpt;
		// Corps traduit : ses paragraphes (`d:`) ; à défaut, le texte d'origine.
		const translatedBody = map ? [...map.entries()].filter(([key]) => key.startsWith('d:') && !key.endsWith('@alt')).map(([, entry]) => entry.value) : [];
		const body = [excerpt, translatedBody.length > 0 ? translatedBody.join(' \n ') : row.content].join(' \n ');
		const points = score(title, body, terms);
		if (points === 0) continue;
		const dateIso = row.published_at ?? row.updated_at;
		const path = postUrlPath(row.slug);
		found.push({
			kind: 'post',
			title,
			url: ctx.secondary ? ctx.secondary.linker.href(path) : path,
			snippet: snippetOf(excerpt || body, terms),
			dateLabel: formatSiteDate(dateIso, ctx.settings),
			score: points,
			order: -Date.parse(dateIso)
		});
	}
	return found;
}

/** Résultats d'une recherche : les mieux placés d'abord, pages avant articles à égalité. */
export async function searchSite(ctx: SearchContext, query: string): Promise<SearchView> {
	const trimmed = query.trim().slice(0, QUERY_MAX);
	const terms = searchTerms(trimmed);
	if (terms.length === 0) return { query: trimmed, tooShort: trimmed.length > 0, results: [] };
	const [pages, posts] = await Promise.all([searchPages(ctx, terms), searchPosts(ctx, terms)]);
	const results = [...pages, ...posts]
		.sort((a, b) => b.score - a.score || (a.kind === b.kind ? a.order - b.order : a.kind === 'page' ? -1 : 1))
		.slice(0, RESULTS_MAX)
		.map(({ score: _score, order: _order, ...result }) => result);
	return { query: trimmed, tooShort: false, results };
}
