/**
 * LIGHTFRAME — Traduction automatique des contenus publiés.
 *
 * À la publication, un contenu entre dans la file. Chaque passage (juste après la publication, à
 * la page Traductions ouverte, puis chaque heure) prend les textes nouveaux ou modifiés, les envoie
 * au moteur du site tant que son offre gratuite le permet, et range les traductions. Un texte saisi
 * à la main n'est jamais retraduit ; si son original change, il reste affiché et passe « à relire ».
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import { markedPieces } from '#lib/content-i18n/marks.js';
import { isValidMarked, richSegments } from '#lib/content-i18n/rich.js';
import { blockSegments, fieldSegments, menuSegments, textHash, type MenuNode, type Segment } from '#lib/content-i18n/strings.js';
import type { Block } from '#lib/types/widget.js';
import { parseStoredRichDoc, plainToRichDoc } from '#lib/utils/rich-text.js';
import { resolveSiteSettings, type SiteLanguage } from '#lib/utils/site-settings.js';
import { slugify } from '#lib/utils/slug.js';
import { ProviderError, type Provider } from './providers.js';
import {
	addUsage,
	dequeue,
	listQueue,
	noteQueueError,
	pruneTranslations,
	readSlugs,
	readTranslations,
	usageOf,
	writeSlug,
	writeTranslations,
	type Owner,
	type QueueEntry,
	type TranslationWrite
} from './store.js';

export interface EngineContext {
	db: D1Like;
	/** Moteur du site, ou null quand la traduction automatique est coupée ou impossible. */
	provider(siteId: string): Promise<Provider | null>;
	/**
	 * Vrai quand le site traduit dans le navigateur de l'administrateur (Lingojet) : sa file attend
	 * la page Traductions, le Worker n'y touche pas.
	 */
	inBrowser?(siteId: string): Promise<boolean>;
	now(): Date;
}

export interface EngineBudget {
	deadline: number;
}

/** Plafond de l'offre gratuite atteint : la suite attend la période suivante. */
export class QuotaReached extends Error {
	constructor(readonly provider: string) {
		super(`quota ${provider}`);
	}
}

interface Source {
	siteId: string;
	segments: Segment[];
	/** Pages et articles : adresse d'origine et titre, pour proposer l'adresse traduite. */
	slug?: { type: 'page' | 'post'; slug: string; isHomepage: boolean };
}

function json<T>(raw: unknown, fallback: T): T {
	if (typeof raw !== 'string' || !raw) return fallback;
	try {
		return JSON.parse(raw) as T;
	} catch {
		return fallback;
	}
}

/** Textes publiés d'un contenu ; null s'il n'existe plus ou n'est pas en ligne. */
export async function loadSource(db: D1Like, owner: Omit<Owner, 'siteId'>): Promise<Source | null> {
	if (owner.type === 'page') {
		const page = await db
			.prepare('SELECT site_id, title, slug, seo, status, is_homepage, content, published_content FROM pages WHERE id = ?1')
			.bind(owner.id)
			.first<{ site_id: string; title: string; slug: string; seo: string; status: string; is_homepage: number; content: string; published_content: string | null }>();
		if (!page || page.status !== 'published') return null;
		const content = json<{ blocks?: Block[] }>(page.published_content ?? page.content, {});
		const seo = json<{ title?: string; description?: string }>(page.seo, {});
		return {
			siteId: page.site_id,
			segments: [...fieldSegments({ title: page.title, 'seo.title': seo.title, 'seo.description': seo.description }), ...blockSegments(content.blocks ?? [])],
			slug: { type: 'page', slug: page.slug, isHomepage: page.is_homepage === 1 }
		};
	}
	if (owner.type === 'post') {
		const post = await db
			.prepare('SELECT site_id, title, slug, excerpt, status, content, content_doc FROM posts WHERE id = ?1')
			.bind(owner.id)
			.first<{ site_id: string; title: string; slug: string; excerpt: string | null; status: string; content: string | null; content_doc: string | null }>();
		if (!post || post.status !== 'published') return null;
		const doc = parseStoredRichDoc(post.content_doc) ?? plainToRichDoc(post.content ?? '');
		return {
			siteId: post.site_id,
			segments: [...fieldSegments({ title: post.title, excerpt: post.excerpt }), ...richSegments(doc)],
			slug: { type: 'post', slug: post.slug, isHomepage: false }
		};
	}
	if (owner.type === 'menu') {
		const menu = await db.prepare('SELECT site_id, items, published_items FROM menus WHERE id = ?1').bind(owner.id).first<{ site_id: string; items: string; published_items: string | null }>();
		if (!menu) return null;
		return { siteId: menu.site_id, segments: menuSegments(json<MenuNode[]>(menu.published_items ?? menu.items, [])) };
	}
	const site = await db.prepare('SELECT id, settings, seo_defaults FROM sites WHERE id = ?1').bind(owner.id).first<{ id: string; settings: string; seo_defaults: string }>();
	if (!site) return null;
	const settings = json<{ tagline?: string }>(site.settings, {});
	const seo = json<{ title?: string; description?: string }>(site.seo_defaults, {});
	return { siteId: site.id, segments: fieldSegments({ tagline: settings.tagline, 'seo.title': seo.title, 'seo.description': seo.description }) };
}

export async function siteLanguages(db: D1Like, siteId: string): Promise<{ main: SiteLanguage; others: SiteLanguage[]; excluded: Set<string> }> {
	const site = await db.prepare('SELECT settings FROM sites WHERE id = ?1').bind(siteId).first<{ settings: string }>();
	const settings = resolveSiteSettings(json(site?.settings, {}));
	const row = await db.prepare('SELECT excluded FROM translation_settings WHERE site_id = ?1').bind(siteId).first<{ excluded: string }>();
	return { main: settings.language, others: settings.languages, excluded: new Set(json<string[]>(row?.excluded, [])) };
}

/** Découpe un texte trop long pour le moteur, aux fins de phrase. */
export function splitLong(text: string, max: number): string[] {
	if (text.length <= max) return [text];
	const parts: string[] = [];
	let current = '';
	for (const sentence of text.match(/[^.!?\n]+[.!?\n]*\s*/g) ?? [text]) {
		if (current && current.length + sentence.length > max) {
			parts.push(current);
			current = '';
		}
		for (let start = 0; start < sentence.length; start += max) {
			const piece = sentence.slice(start, start + max);
			if (current.length + piece.length > max) {
				parts.push(current);
				current = '';
			}
			current += piece;
		}
	}
	if (current) parts.push(current);
	return parts;
}

/** Résultat plausible : non vide et d'une longueur proche de l'original. */
export function plausible(source: string, translated: string): boolean {
	const trimmed = translated.trim();
	return trimmed.length > 0 && trimmed.length <= source.length * 4 + 40;
}

class Translator {
	constructor(
		private ctx: EngineContext,
		private provider: Provider,
		private budget: EngineBudget
	) {}

	private async spend(texts: string[]): Promise<void> {
		if (Date.now() >= this.budget.deadline) throw new QuotaReached('deadline');
		const period = this.provider.period(this.ctx.now());
		const local = await usageOf(this.ctx.db, this.provider.scope, period);
		let account = 0;
		if (this.provider.accountUsage) {
			try {
				account = await this.provider.accountUsage(period);
			} catch {
				// Consommation du compte illisible : rien ne part avant de pouvoir la relire.
				throw new QuotaReached(this.provider.id);
			}
		}
		// La mesure du compte arrive avec du retard : le compteur de l'instance couvre ses propres envois récents.
		const used = Math.max(local, account);
		if (used + this.provider.estimate(texts) > this.provider.cap) throw new QuotaReached(this.provider.id);
	}

	/** Traduit une liste, par envois de la taille que le moteur accepte. */
	private async send(texts: string[], format: 'plain' | 'marked', source: string, target: string): Promise<string[]> {
		const out: string[] = [];
		let batch: string[] = [];
		const flush = async () => {
			if (batch.length === 0) return;
			await this.spend(batch);
			try {
				const result = await this.provider.translate({ texts: batch, format, source, target });
				await addUsage(this.ctx.db, this.provider.scope, this.provider.period(this.ctx.now()), result.units);
				out.push(...result.texts);
			} catch (cause) {
				if (cause instanceof ProviderError && cause.quota) throw new QuotaReached(this.provider.id);
				// Un envoi groupé refusé (réponse mal formée) est refait texte par texte.
				if (cause instanceof ProviderError && batch.length > 1) {
					for (const text of batch) out.push(...(await this.send([text], format, source, target)));
				} else {
					throw cause;
				}
			}
			batch = [];
		};
		for (const text of texts) {
			const size = batch.reduce((sum, item) => sum + item.length, 0);
			if (batch.length >= this.provider.maxBatch.texts || (batch.length > 0 && size + text.length > this.provider.maxBatch.chars)) await flush();
			batch.push(text);
		}
		await flush();
		return out;
	}

	/** Textes simples, envoyés ensemble autant que le moteur l'accepte ; null pour une réponse écartée. */
	async plainMany(texts: string[], source: string, target: string): Promise<Array<string | null>> {
		const results: Array<string | null> = texts.map(() => null);
		const short = texts.map((text, index) => ({ text, index })).filter((entry) => entry.text.length <= this.provider.maxText);
		if (short.length > 0) {
			const out = await this.send(short.map((entry) => entry.text), 'plain', source, target);
			short.forEach((entry, position) => {
				const value = out[position];
				results[entry.index] = value !== undefined && plausible(entry.text, value) ? value : null;
			});
		}
		for (const [index, text] of texts.entries()) {
			if (text.length > this.provider.maxText) results[index] = await this.plain(text, source, target);
		}
		return results;
	}

	async plain(text: string, source: string, target: string): Promise<string | null> {
		const parts = splitLong(text, this.provider.maxText);
		const translated = (await this.send(parts, 'plain', source, target)).join('');
		return plausible(text, translated) ? translated : null;
	}

	async marked(text: string, source: string, target: string): Promise<string | null> {
		if (this.provider.keepsMarks && text.length <= this.provider.maxText) {
			const [translated] = await this.send([text], 'marked', source, target);
			if (translated !== undefined && isValidMarked(text, translated) && plausible(text, translated)) return translated;
		}
		// Moteur qui ne garde pas les repères, ou réponse aux repères faux : chaque morceau de
		// texte est traduit seul et les repères d'origine reviennent autour.
		const pieces = markedPieces(text);
		let rebuilt = '';
		for (const piece of pieces) rebuilt += piece.translate ? ((await this.plain(piece.text, source, target)) ?? piece.text) : piece.text;
		return isValidMarked(text, rebuilt) ? rebuilt : null;
	}
}

const GERMAN: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', Ä: 'Ae', Ö: 'Oe', Ü: 'Ue', ß: 'ss' };

export async function proposeSlug(ctx: Pick<EngineContext, 'db' | 'now'>, owner: Owner & { type: 'page' | 'post' }, source: NonNullable<Source['slug']>, lang: string, title: string): Promise<void> {
	if (source.isHomepage) return;
	// En allemand, ä, ö, ü s'écrivent ae, oe, ue dans une adresse (« Über » donne « ueber »).
	const spelled = lang === 'de' ? title.replace(/[äöüÄÖÜß]/g, (char) => GERMAN[char]) : title;
	const last = slugify(spelled);
	if (!last) return;
	let slug = last;
	const segments = source.slug.replace(/^\/+|\/+$/g, '').split('/');
	if (owner.type === 'page' && segments.length > 1) {
		// Page imbriquée : le dossier prend l'adresse traduite de la page parente, s'il y en a une.
		const parentSlug = segments.slice(0, -1).join('/');
		const parent = await ctx.db
			.prepare("SELECT id FROM pages WHERE site_id = ?1 AND (slug = ?2 OR slug = '/' || ?2)")
			.bind(owner.siteId, parentSlug)
			.first<{ id: string }>();
		const translatedParent = parent ? (await readSlugs(ctx.db, owner.siteId, 'page', lang)).get(parent.id) : undefined;
		slug = `${translatedParent ?? parentSlug}/${last}`;
	}
	for (let attempt = 1; attempt <= 20; attempt += 1) {
		const candidate = attempt === 1 ? slug : `${slug}-${attempt}`;
		if (await writeSlug(ctx.db, owner, lang, candidate, 'machine', ctx.now())) return;
		const current = (await readSlugs(ctx.db, owner.siteId, owner.type, lang)).get(owner.id);
		if (current !== undefined) return;
	}
}

/** Texte que la machine doit traduire : jamais traduit, ou traduit par elle avant que l'original change. */
export function needsMachine(segment: Segment, found: { origin: 'machine' | 'human'; sourceHash: string } | undefined): boolean {
	return !found || (found.origin === 'machine' && found.sourceHash !== textHash(segment.text));
}

export interface OwnerResult {
	/** Vrai quand toutes les langues sont à jour. */
	done: boolean;
	translated: number;
	/** Réponses écartées (vides, trop longues, repères faux) : ces textes gardent la langue principale. */
	rejected: number;
}

/** Lots de textes de la taille qu'un envoi accepte. */
function batchesOf<T extends { text: string }>(items: T[], limit: { texts: number; chars: number }): T[][] {
	const batches: T[][] = [];
	let current: T[] = [];
	let size = 0;
	for (const item of items) {
		if (current.length > 0 && (current.length >= limit.texts || size + item.text.length > limit.chars)) {
			batches.push(current);
			current = [];
			size = 0;
		}
		current.push(item);
		size += item.text.length;
	}
	if (current.length > 0) batches.push(current);
	return batches;
}

/** Traduit ce qui manque d'un contenu, dans toutes les langues secondaires de son site. */
export async function translateOwner(ctx: EngineContext, entry: Pick<QueueEntry, 'type' | 'id'> & { siteId?: string }, budget: EngineBudget): Promise<OwnerResult> {
	const source = await loadSource(ctx.db, entry);
	if (!source) {
		// Contenu supprimé : ses traductions partent avec lui. Une page repassée en brouillon les garde.
		const table = { page: 'pages', post: 'posts', menu: 'menus', site: 'sites' }[entry.type];
		const exists = await ctx.db.prepare(`SELECT 1 AS found FROM ${table} WHERE id = ?1`).bind(entry.id).first<{ found: number }>();
		if (!exists && 'siteId' in entry && typeof entry.siteId === 'string') await pruneTranslations(ctx.db, { siteId: entry.siteId, type: entry.type, id: entry.id });
		return { done: true, translated: 0, rejected: 0 };
	}
	const owner: Owner = { siteId: source.siteId, type: entry.type, id: entry.id };
	await pruneTranslations(ctx.db, owner, new Set(source.segments.map((segment) => segment.key)));
	const { main, others, excluded } = await siteLanguages(ctx.db, owner.siteId);
	if (others.length === 0 || excluded.has(`${owner.type}:${owner.id}`)) return { done: true, translated: 0, rejected: 0 };
	const provider = await ctx.provider(owner.siteId);
	if (!provider) return { done: true, translated: 0, rejected: 0 };
	const translator = new Translator(ctx, provider, budget);

	let translated = 0;
	let rejected = 0;
	const store = async (segment: Segment, lang: string, value: string | null) => {
		if (value === null) {
			rejected += 1;
			return;
		}
		const write: TranslationWrite = { key: segment.key, value, sourceHash: textHash(segment.text), origin: 'machine', reviewed: false };
		await writeTranslations(ctx.db, owner, lang, [write], ctx.now());
		translated += 1;
		if (segment.key === 'f:title' && source.slug && (owner.type === 'page' || owner.type === 'post')) {
			await proposeSlug(ctx, { ...owner, type: owner.type }, source.slug, lang, value);
		}
	};
	for (const lang of others) {
		const existing = await readTranslations(ctx.db, owner, lang);
		const todo = source.segments.filter((segment) => needsMachine(segment, existing.get(segment.key)));
		// Textes simples par lots (un appel pour plusieurs textes), textes à repères un par un.
		for (const batch of batchesOf(todo.filter((segment) => segment.format === 'plain'), provider.maxBatch)) {
			const values = await translator.plainMany(batch.map((segment) => segment.text), main, lang);
			for (const [index, segment] of batch.entries()) await store(segment, lang, values[index]);
		}
		for (const segment of todo.filter((entry) => entry.format === 'marked')) {
			await store(segment, lang, await translator.marked(segment.text, main, lang));
		}
		// Adresse manquante alors que le titre est déjà traduit (titre corrigé à la main avant).
		if (source.slug && (owner.type === 'page' || owner.type === 'post')) {
			const title = (await readTranslations(ctx.db, owner, lang)).get('f:title');
			const slugs = await readSlugs(ctx.db, owner.siteId, owner.type, lang);
			if (title && !slugs.has(owner.id)) await proposeSlug(ctx, { ...owner, type: owner.type }, source.slug, lang, title.value);
		}
	}
	return { done: true, translated, rejected };
}

export const MAX_ATTEMPTS = 5;

export interface QueueReport {
	processed: number;
	translated: number;
	waiting: number;
	/** Moteurs arrivés au bout de leur offre gratuite pendant ce passage. */
	capped: string[];
	errors: number;
}

/** Fait avancer la file, d'un site ou de toute l'instance, jusqu'au bout du budget. */
export async function runQueue(ctx: EngineContext, budget: EngineBudget, siteId?: string, settleMs = 0): Promise<QueueReport> {
	const report: QueueReport = { processed: 0, translated: 0, waiting: 0, capped: [], errors: 0 };
	const capped = new Set<string>();
	const settled = ctx.now().getTime() - settleMs;
	for (const entry of await listQueue(ctx.db, siteId, 200)) {
		// Un contenu encore en cours d'écriture (article enregistré toutes les deux secondes)
		// attend que la saisie se calme, pour ne pas être traduit à chaque enregistrement.
		if (Date.parse(entry.queuedAt) > settled || Date.now() >= budget.deadline) {
			report.waiting += 1;
			continue;
		}
		// Après plusieurs échecs, le contenu reste en file, visible dans l'administration, sans
		// consommer l'offre gratuite chaque heure ; une nouvelle publication le remet à zéro.
		if (entry.attempts >= MAX_ATTEMPTS) {
			report.waiting += 1;
			continue;
		}
		if (await ctx.inBrowser?.(entry.siteId).catch(() => false)) {
			report.waiting += 1;
			continue;
		}
		const provider = await ctx.provider(entry.siteId).catch(() => null);
		if (provider && capped.has(provider.scope)) {
			report.waiting += 1;
			continue;
		}
		try {
			const result = await translateOwner(ctx, entry, budget);
			report.translated += result.translated;
			if (result.rejected > 0) await noteQueueError(ctx.db, entry, `rejected:${result.rejected}`);
			else if (result.done) await dequeue(ctx.db, entry, entry.queuedAt);
			report.processed += 1;
		} catch (cause) {
			if (cause instanceof QuotaReached) {
				if (cause.provider !== 'deadline' && provider) {
					capped.add(provider.scope);
					report.capped.push(cause.provider);
				}
				report.waiting += 1;
				continue;
			}
			report.errors += 1;
			await noteQueueError(ctx.db, entry, cause instanceof Error ? cause.message : String(cause));
		}
	}
	report.capped = [...new Set(report.capped)];
	return report;
}
