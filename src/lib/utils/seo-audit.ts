/**
 * LIGHTFRAME — Vérification SEO d'une page à partir de son HTML rendu.
 *
 * On lit le vrai HTML servi (pas les blocs) : ce que voient les moteurs, widgets compris.
 * `extractSeoFacts` tourne dans le navigateur (DOMParser) ; `auditFacts` est pur.
 */
import { m } from '#lib/paraglide/messages.js';

export const TITLE_MAX = 60;
export const TITLE_MIN = 15;
export const DESCRIPTION_MAX = 160;
export const DESCRIPTION_MIN = 50;
export const THIN_CONTENT_WORDS = 150;

export interface SeoFacts {
	title: string;
	description: string;
	robots: string;
	ogImage: string;
	h1Count: number;
	imageCount: number;
	/** Adresses des images sans texte alternatif utile. */
	imagesWithoutAlt: string[];
	words: number;
}

export type SeoLevel = 'error' | 'warning' | 'ok';

export interface SeoCheck {
	id: string;
	level: SeoLevel;
	label: string;
}

/** Une image sans alt est acceptable si le lien ou la carte qui l'entoure porte déjà un texte. */
function isDecorative(img: HTMLImageElement): boolean {
	if (img.getAttribute('role') === 'presentation' || img.closest('[aria-hidden="true"]')) return true;
	const holder = img.closest('a, button, figure, li, article');
	return Boolean(holder?.textContent?.trim());
}

export function extractSeoFacts(doc: Document): SeoFacts {
	const meta = (selector: string) => doc.querySelector(selector)?.getAttribute('content')?.trim() ?? '';
	const body = doc.body;
	const images = Array.from(body?.querySelectorAll('img') ?? []);
	const imagesWithoutAlt = images
		.filter((img) => {
			const alt = img.getAttribute('alt');
			if (alt === null) return true;
			return alt.trim() === '' && !isDecorative(img);
		})
		.map((img) => img.getAttribute('src') ?? '');

	const textRoot = (body?.cloneNode(true) as HTMLElement | undefined) ?? null;
	textRoot?.querySelectorAll('script, style, noscript, template').forEach((node) => node.remove());
	const text = textRoot?.textContent ?? '';

	return {
		title: doc.title.trim(),
		description: meta('meta[name="description"]'),
		robots: meta('meta[name="robots"]').toLowerCase(),
		ogImage: meta('meta[property="og:image"]'),
		h1Count: body?.querySelectorAll('h1').length ?? 0,
		imageCount: images.length,
		imagesWithoutAlt,
		words: text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0
	};
}

/** HTML d'une page du site, lu dans le navigateur, puis analysé. */
export async function fetchSeoFacts(path: string, init: RequestInit = {}): Promise<SeoFacts> {
	const response = await fetch(path, { ...init, headers: { Accept: 'text/html' } });
	if (!response.ok) throw new Error(m.seo_page_status({ status: response.status }));
	const html = await response.text();
	return extractSeoFacts(new DOMParser().parseFromString(html, 'text/html'));
}

export interface AuditContext {
	/** Autres pages du site qui ont exactement le même titre. */
	sameTitleAs?: string[];
	sameDescriptionAs?: string[];
}

/** Trois pages nommées au plus, le reste compté. */
function pageList(paths: string[]): string {
	const shown = paths.slice(0, 3).join(', ');
	const rest = paths.length - 3;
	return rest > 0 ? m.seo_pages_more({ count: rest, shown }) : shown;
}

export function auditFacts(facts: SeoFacts, context: AuditContext = {}): SeoCheck[] {
	const checks: SeoCheck[] = [];
	const add = (id: string, level: SeoLevel, label: string) => checks.push({ id, level, label });

	if (facts.robots.includes('noindex')) {
		add('indexable', 'error', m.seo_c_noindex());
	} else {
		add('indexable', 'ok', m.seo_c_indexable());
	}

	const titleLength = facts.title.length;
	if (!titleLength) add('title', 'error', m.seo_c_no_title());
	else if (titleLength > TITLE_MAX) add('title', 'warning', m.seo_c_title_long({ count: titleLength, max: TITLE_MAX }));
	else if (titleLength < TITLE_MIN) add('title', 'warning', m.seo_c_title_short({ count: titleLength }));
	else add('title', 'ok', m.seo_c_title_ok({ count: titleLength }));

	if (context.sameTitleAs?.length) {
		add('title-duplicate', 'warning', m.seo_c_same_title({ pages: pageList(context.sameTitleAs) }));
	}

	const descriptionLength = facts.description.length;
	if (!descriptionLength) add('description', 'warning', m.seo_c_no_description());
	else if (descriptionLength > DESCRIPTION_MAX)
		add('description', 'warning', m.seo_c_description_long({ count: descriptionLength, max: DESCRIPTION_MAX }));
	else if (descriptionLength < DESCRIPTION_MIN)
		add('description', 'warning', m.seo_c_description_short({ count: descriptionLength }));
	else add('description', 'ok', m.seo_c_description_ok({ count: descriptionLength }));

	if (context.sameDescriptionAs?.length) {
		add('description-duplicate', 'warning', m.seo_c_same_description({ pages: pageList(context.sameDescriptionAs) }));
	}

	if (facts.h1Count === 0) add('h1', 'warning', m.seo_c_no_h1());
	else if (facts.h1Count > 1) add('h1', 'warning', m.seo_c_many_h1({ count: facts.h1Count }));
	else add('h1', 'ok', m.seo_c_one_h1());

	if (facts.imagesWithoutAlt.length) {
		add('alt', 'warning', m.seo_c_alt_missing({ count: facts.imagesWithoutAlt.length, total: facts.imageCount }));
	} else if (facts.imageCount) {
		add('alt', 'ok', m.seo_c_alt_ok());
	}

	if (!facts.ogImage) add('og-image', 'warning', m.seo_c_no_og());
	else add('og-image', 'ok', m.seo_c_og_ok());

	if (facts.words < THIN_CONTENT_WORDS) add('content', 'warning', m.seo_c_thin({ count: facts.words }));
	else add('content', 'ok', m.seo_c_words({ count: facts.words }));

	return checks;
}

/** Pages qui partagent une même valeur (titre ou description), valeur vide exclue. */
export function duplicatesBy<T>(items: T[], value: (item: T) => string, label: (item: T) => string): Map<T, string[]> {
	const groups = new Map<string, T[]>();
	for (const item of items) {
		const key = value(item).trim().toLocaleLowerCase('fr');
		if (!key) continue;
		groups.set(key, [...(groups.get(key) ?? []), item]);
	}
	const result = new Map<T, string[]>();
	for (const group of groups.values()) {
		if (group.length < 2) continue;
		for (const item of group) {
			result.set(
				item,
				group.filter((other) => other !== item).map(label)
			);
		}
	}
	return result;
}
