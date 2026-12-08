/**
 * LIGHTFRAME — Traduction dans le navigateur de l'administrateur (moteur Lingojet).
 *
 * Le Worker ne traduit rien : il donne à la page Traductions un lot de textes de la file, puis
 * range ce que le navigateur renvoie. Tout ce qui revient est traité comme une réponse de moteur :
 * le texte doit encore exister dans la version en ligne, avec la même empreinte, la traduction
 * doit être plausible et garder ses repères, et un texte saisi à la main n'est jamais réécrit.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import { isValidMarked } from '#lib/content-i18n/rich.js';
import { textHash, type Segment } from '#lib/content-i18n/strings.js';
import { loadSource, needsMachine, plausible, proposeSlug, siteLanguages } from './engine.js';
import { dequeue, listQueue, noteQueueError, pruneTranslations, readSlugs, readTranslations, writeTranslations, type Owner, type OwnerType, type QueueEntry } from './store.js';

export interface BrowserContext {
	db: D1Like;
	now(): Date;
}

/**
 * Taille d'un lot ; nombre de contenus regardés plus loin dans la file pour en trouver un dans la
 * langue déjà chargée par le navigateur ; nombre de textes écartés que le navigateur peut rappeler.
 */
export const BROWSER_BATCH = { texts: 40, chars: 8_000, lookahead: 12, excluded: 400 } as const;

/** Référence d'un texte dans une langue, pour la liste des textes que le navigateur a déjà essayés. */
export const browserRef = (owner: { type: OwnerType; id: string }, lang: string, key: string): string => `${owner.type}:${owner.id}:${lang}:${key}`;

export interface BrowserItem {
	key: string;
	format: Segment['format'];
	text: string;
	/** Empreinte de l'original, à renvoyer avec la traduction. */
	hash: string;
}

export interface BrowserBatch {
	type: OwnerType;
	id: string;
	source: string;
	target: string;
	items: BrowserItem[];
}

export interface BrowserBatchAnswer {
	/** Lot à traduire ; null quand la file n'a plus rien pour ce navigateur. */
	batch: BrowserBatch | null;
	/** Contenus encore en file après cet appel. */
	waiting: number;
}

const LANG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})?$/;
const OWNER_TABLES: Record<OwnerType, string> = { page: 'pages', post: 'posts', menu: 'menus', site: 'sites' };

/** Ce qui reste à traduire d'un contenu de la file, par langue ; null quand il n'a plus rien à y faire. */
async function pendingOf(ctx: BrowserContext, entry: QueueEntry, tried: ReadonlySet<string>): Promise<{ main: string; todo: Map<string, Segment[]> } | null> {
	const source = await loadSource(ctx.db, entry);
	if (!source) {
		// Contenu supprimé : ses traductions partent avec lui. Une page repassée en brouillon les garde.
		const exists = await ctx.db.prepare(`SELECT 1 AS found FROM ${OWNER_TABLES[entry.type]} WHERE id = ?1`).bind(entry.id).first<{ found: number }>();
		if (!exists) await pruneTranslations(ctx.db, entry);
		return null;
	}
	if (source.siteId !== entry.siteId) return null;
	const owner: Owner = { siteId: entry.siteId, type: entry.type, id: entry.id };
	await pruneTranslations(ctx.db, owner, new Set(source.segments.map((segment) => segment.key)));
	const { main, others, excluded } = await siteLanguages(ctx.db, owner.siteId);
	if (others.length === 0 || excluded.has(`${owner.type}:${owner.id}`)) return null;
	const todo = new Map<string, Segment[]>();
	for (const lang of others) {
		const existing = await readTranslations(ctx.db, owner, lang);
		const segments = source.segments.filter((segment) => needsMachine(segment, existing.get(segment.key)));
		if (segments.length > 0) {
			// Les textes déjà écartés pendant ce passage ne sont pas redonnés, mais gardent le contenu en file.
			todo.set(lang, segments.filter((segment) => !tried.has(browserRef(owner, lang, segment.key))));
			continue;
		}
		// Adresse manquante alors que le titre est déjà traduit (titre corrigé à la main avant).
		if (source.slug && (owner.type === 'page' || owner.type === 'post')) {
			const title = existing.get('f:title');
			const slugs = await readSlugs(ctx.db, owner.siteId, owner.type, lang);
			if (title && !slugs.has(owner.id)) await proposeSlug(ctx, { ...owner, type: owner.type }, source.slug, lang, title.value);
		}
	}
	return todo.size > 0 ? { main, todo } : null;
}

function batchOf(entry: QueueEntry, source: string, target: string, segments: Segment[]): BrowserBatch {
	const items: BrowserItem[] = [];
	let size = 0;
	for (const segment of segments) {
		if (items.length > 0 && (items.length >= BROWSER_BATCH.texts || size + segment.text.length > BROWSER_BATCH.chars)) break;
		items.push({ key: segment.key, format: segment.format, text: segment.text, hash: textHash(segment.text) });
		size += segment.text.length;
	}
	return { type: entry.type, id: entry.id, source, target, items };
}

/**
 * Prochain lot de la file d'un site : les textes d'un contenu, dans une langue. `prefer` est la
 * langue dont le navigateur a déjà le modèle en mémoire : un contenu proche dans la file qui
 * l'attend passe d'abord, pour ne pas recharger un modèle à chaque lot. `tried` liste les textes
 * dont la traduction a été écartée pendant ce passage (voir `browserRef`). Un contenu qui n'a plus
 * rien à traduire sort de la file.
 *
 * Le nombre d'échecs d'un contenu (`attempts`) n'est pas regardé ici : il protège l'offre gratuite
 * des moteurs du Worker, et Lingojet n'en a pas.
 */
export async function nextBrowserBatch(ctx: BrowserContext, siteId: string, prefer?: string, tried: ReadonlySet<string> = new Set()): Promise<BrowserBatchAnswer> {
	const queue = await listQueue(ctx.db, siteId, 200);
	let waiting = queue.length;
	let other: BrowserBatch | null = null;
	let ahead = 0;
	for (const entry of queue) {
		if (other && (ahead += 1) > BROWSER_BATCH.lookahead) break;
		const pending = await pendingOf(ctx, entry, tried);
		if (!pending) {
			await dequeue(ctx.db, entry, entry.queuedAt);
			waiting -= 1;
			continue;
		}
		const preferred = prefer ? pending.todo.get(prefer) : undefined;
		if (prefer && preferred?.length) return { batch: batchOf(entry, pending.main, prefer, preferred), waiting };
		if (!other) {
			const found = [...pending.todo].find(([, segments]) => segments.length > 0);
			if (found) other = batchOf(entry, pending.main, found[0], found[1]);
		}
		if (other && !prefer) break;
	}
	return { batch: other, waiting };
}

/** Corps JSON d'une requête ; null s'il est trop gros ou illisible. */
export async function readJsonBody(request: Request, maxChars: number): Promise<unknown> {
	const text = await request.text();
	if (text.length > maxChars) return null;
	try {
		return JSON.parse(text) as unknown;
	} catch {
		return null;
	}
}

/** Corps de la demande de lot, vérifié ; null s'il n'a pas la forme attendue. */
export function parseBrowserBatchRequest(body: unknown): { prefer?: string; tried: Set<string> } | null {
	if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
	const { prefer, tried } = body as Record<string, unknown>;
	if (prefer !== undefined && (typeof prefer !== 'string' || !LANG.test(prefer))) return null;
	if (tried !== undefined && (!Array.isArray(tried) || tried.length > BROWSER_BATCH.excluded || !tried.every((entry) => typeof entry === 'string' && entry.length <= 500))) return null;
	return { prefer, tried: new Set((tried as string[] | undefined) ?? []) };
}

export interface BrowserResultItem {
	key: string;
	hash: string;
	/** null : le navigateur n'a pas su traduire ce texte. */
	value: string | null;
}

export interface BrowserResult {
	type: OwnerType;
	id: string;
	lang: string;
	items: BrowserResultItem[];
}

const MAX_RESULT_ITEMS = BROWSER_BATCH.texts;
const MAX_VALUE_LENGTH = 60_000;

/** Corps de la requête de résultat, vérifié champ par champ ; null s'il n'a pas la forme attendue. */
export function parseBrowserResult(body: unknown): BrowserResult | null {
	if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
	const { type, id, lang, items } = body as Record<string, unknown>;
	if (typeof type !== 'string' || !Object.hasOwn(OWNER_TABLES, type)) return null;
	if (typeof id !== 'string' || !/^[\w-]{1,80}$/.test(id)) return null;
	if (typeof lang !== 'string' || !LANG.test(lang)) return null;
	if (!Array.isArray(items) || items.length === 0 || items.length > MAX_RESULT_ITEMS) return null;
	const parsed: BrowserResultItem[] = [];
	for (const item of items as unknown[]) {
		if (typeof item !== 'object' || item === null) return null;
		const { key, hash, value } = item as Record<string, unknown>;
		if (typeof key !== 'string' || key.length === 0 || key.length > 300) return null;
		if (typeof hash !== 'string' || hash.length === 0 || hash.length > 64) return null;
		if (value !== null && (typeof value !== 'string' || value.length > MAX_VALUE_LENGTH)) return null;
		parsed.push({ key, hash, value });
	}
	return { type: type as OwnerType, id, lang, items: parsed };
}

export interface BrowserResultReport {
	stored: number;
	/** Clés des réponses écartées (vides, trop longues, repères faux) : ces textes gardent la langue principale. */
	rejected: string[];
	/** Textes ignorés : original modifié ou disparu entre-temps, déjà traduit, ou corrigé à la main. */
	skipped: number;
}

/** Range les traductions faites dans le navigateur, avec l'origine machine. */
export async function saveBrowserResult(ctx: BrowserContext, siteId: string, result: BrowserResult): Promise<BrowserResultReport> {
	const report: BrowserResultReport = { stored: 0, rejected: [], skipped: 0 };
	const owner: Owner = { siteId, type: result.type, id: result.id };
	const source = await loadSource(ctx.db, owner);
	const { others, excluded } = await siteLanguages(ctx.db, siteId);
	// Contenu dépublié, d'un autre site, exclu, ou langue retirée depuis l'envoi du lot : rien n'est écrit.
	if (!source || source.siteId !== siteId || !(others as string[]).includes(result.lang) || excluded.has(`${owner.type}:${owner.id}`)) {
		report.skipped = result.items.length;
		return report;
	}
	const byKey = new Map(source.segments.map((segment) => [segment.key, segment]));
	const existing = await readTranslations(ctx.db, owner, result.lang);
	const seen = new Set<string>();
	for (const item of result.items) {
		const segment = byKey.get(item.key);
		if (!segment || seen.has(item.key) || item.hash !== textHash(segment.text) || !needsMachine(segment, existing.get(item.key))) {
			report.skipped += 1;
			continue;
		}
		seen.add(item.key);
		const value = item.value?.replace(/\r\n?/g, '\n').trim() ?? '';
		if (!plausible(segment.text, value) || (segment.format === 'marked' && !isValidMarked(segment.text, value))) {
			report.rejected.push(segment.key);
			continue;
		}
		await writeTranslations(ctx.db, owner, result.lang, [{ key: segment.key, value, sourceHash: item.hash, origin: 'machine', reviewed: false }], ctx.now());
		report.stored += 1;
		if (segment.key === 'f:title' && source.slug && (owner.type === 'page' || owner.type === 'post')) {
			await proposeSlug(ctx, { ...owner, type: owner.type }, source.slug, result.lang, value);
		}
	}
	if (report.rejected.length > 0) await noteQueueError(ctx.db, owner, `rejected:${report.rejected.length}`);
	return report;
}
