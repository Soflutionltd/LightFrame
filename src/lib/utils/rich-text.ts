/**
 * LIGHTFRAME — Texte riche des articles.
 *
 * L'éditeur (Tiptap) produit un document JSON. Il est nettoyé à l'enregistrement, puis
 * rendu en HTML par le serveur : le site public ne charge ni éditeur ni script, et rien
 * de ce qu'un rédacteur colle ne peut y faire entrer une balise ou une adresse non prévue.
 * Seuls les nœuds, marques et attributs listés ici existent ; tout le reste est écarté.
 */

export type RichMarkType = 'bold' | 'italic' | 'underline' | 'strike' | 'code' | 'link';

export interface RichMark {
	type: RichMarkType;
	attrs?: { href: string };
}

export type RichNodeType =
	| 'paragraph'
	| 'heading'
	| 'bulletList'
	| 'orderedList'
	| 'listItem'
	| 'blockquote'
	| 'codeBlock'
	| 'horizontalRule'
	| 'hardBreak'
	| 'image'
	| 'text';

export interface RichNode {
	type: RichNodeType;
	attrs?: Record<string, string | number>;
	content?: RichNode[];
	text?: string;
	marks?: RichMark[];
}

export interface RichDoc {
	type: 'doc';
	content: RichNode[];
}

/** Le titre de l'article est le h1 de sa page : le corps commence au niveau 2. */
export const HEADING_LEVELS = [2, 3, 4] as const;
export type HeadingLevel = (typeof HEADING_LEVELS)[number];

const MAX_DEPTH = 12;
const MAX_NODES = 20_000;
/** Une ligne D1 plafonne à 2 Mo. */
export const MAX_RICH_TEXT_CHARS = 1_500_000;
const WORDS_PER_MINUTE = 230;

const MARK_TYPES: readonly RichMarkType[] = ['bold', 'italic', 'underline', 'strike', 'code', 'link'];
/** Nœuds qui contiennent du texte, des sauts de ligne et des images en ligne. */
const INLINE_PARENTS: readonly RichNodeType[] = ['paragraph', 'heading'];

export class RichTextError extends Error {}

/**
 * Les navigateurs lisent `\\` comme `/` et ignorent tabulations et retours à la ligne :
 * `/\\hôte` ou `/<tab>/hôte` mèneraient à un autre site sous l'apparence d'un chemin.
 */
const UNSAFE_URL_CHARS = /[\\\u0000-\u001f\u007f]/;

/** Adresse de lien admise : web, courriel, téléphone, page du site ou ancre. */
export function safeLinkHref(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	const href = value.trim();
	if (!href || href.length > 2_000 || UNSAFE_URL_CHARS.test(href)) return null;
	if (/^(https?:\/\/|mailto:|tel:)/i.test(href)) return href;
	// Chemin du site ou ancre ; `//hôte` désignerait un autre site.
	if (/^(\/(?!\/)|#)/.test(href)) return href;
	return null;
}

/** Adresse d'image admise : web ou fichier du site. */
export function safeImageSrc(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	const src = value.trim();
	if (!src || src.length > 2_000 || UNSAFE_URL_CHARS.test(src)) return null;
	return /^(https?:\/\/|\/(?!\/))/i.test(src) ? src : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cleanMarks(raw: unknown): RichMark[] {
	if (!Array.isArray(raw)) return [];
	const marks: RichMark[] = [];
	for (const entry of raw) {
		if (!isRecord(entry)) continue;
		const type = entry.type as RichMarkType;
		if (!MARK_TYPES.includes(type) || marks.some((mark) => mark.type === type)) continue;
		if (type === 'link') {
			const href = safeLinkHref(isRecord(entry.attrs) ? entry.attrs.href : null);
			if (href) marks.push({ type, attrs: { href } });
		} else {
			marks.push({ type });
		}
	}
	return marks;
}

function shortText(value: unknown, max: number): string {
	return typeof value === 'string' ? value.slice(0, max) : '';
}

class Cleaner {
	private nodes = 0;

	private count(): void {
		this.nodes += 1;
		if (this.nodes > MAX_NODES) throw new RichTextError('Texte trop long.');
	}

	private inline(raw: unknown, depth: number): RichNode[] {
		if (!Array.isArray(raw) || depth > MAX_DEPTH) return [];
		const result: RichNode[] = [];
		for (const entry of raw) {
			if (!isRecord(entry)) continue;
			this.count();
			if (entry.type === 'text') {
				if (typeof entry.text !== 'string' || entry.text.length === 0) continue;
				const marks = cleanMarks(entry.marks);
				result.push(marks.length > 0 ? { type: 'text', text: entry.text, marks } : { type: 'text', text: entry.text });
			} else if (entry.type === 'hardBreak') {
				result.push({ type: 'hardBreak' });
			} else {
				// Nœud inconnu ou bloc glissé dans une ligne : son texte est gardé.
				result.push(...this.inline(entry.content, depth + 1));
			}
		}
		return result;
	}

	private codeText(raw: unknown): string {
		if (!Array.isArray(raw)) return '';
		return raw.map((entry) => (isRecord(entry) && typeof entry.text === 'string' ? entry.text : '')).join('');
	}

	private items(raw: unknown, depth: number): RichNode[] {
		if (!Array.isArray(raw)) return [];
		const items: RichNode[] = [];
		for (const entry of raw) {
			if (!isRecord(entry) || entry.type !== 'listItem') continue;
			this.count();
			const content = this.blocks(entry.content, depth + 1);
			if (content.length > 0) items.push({ type: 'listItem', content });
		}
		return items;
	}

	blocks(raw: unknown, depth: number): RichNode[] {
		if (!Array.isArray(raw) || depth > MAX_DEPTH) return [];
		const result: RichNode[] = [];
		for (const entry of raw) {
			if (!isRecord(entry)) continue;
			this.count();
			const attrs = isRecord(entry.attrs) ? entry.attrs : {};
			switch (entry.type) {
				case 'paragraph':
					result.push({ type: 'paragraph', content: this.inline(entry.content, depth + 1) });
					break;
				case 'heading': {
					const level = HEADING_LEVELS.find((allowed) => allowed === attrs.level) ?? HEADING_LEVELS[0];
					const content = this.inline(entry.content, depth + 1);
					if (content.length > 0) result.push({ type: 'heading', attrs: { level }, content });
					break;
				}
				case 'bulletList': {
					const content = this.items(entry.content, depth + 1);
					if (content.length > 0) result.push({ type: 'bulletList', content });
					break;
				}
				case 'orderedList': {
					const content = this.items(entry.content, depth + 1);
					const start = typeof attrs.start === 'number' && Number.isInteger(attrs.start) && attrs.start > 1 ? attrs.start : 1;
					if (content.length > 0) {
						result.push(start > 1 ? { type: 'orderedList', attrs: { start }, content } : { type: 'orderedList', content });
					}
					break;
				}
				case 'blockquote': {
					const content = this.blocks(entry.content, depth + 1);
					if (content.length > 0) result.push({ type: 'blockquote', content });
					break;
				}
				case 'codeBlock': {
					const text = this.codeText(entry.content);
					const language = /^[a-z0-9+#-]{1,30}$/i.test(String(attrs.language ?? '')) ? String(attrs.language) : '';
					const node: RichNode = { type: 'codeBlock' };
					if (language) node.attrs = { language };
					if (text) node.content = [{ type: 'text', text }];
					result.push(node);
					break;
				}
				case 'horizontalRule':
					result.push({ type: 'horizontalRule' });
					break;
				case 'image': {
					const src = safeImageSrc(attrs.src);
					if (!src) break;
					const image: RichNode = { type: 'image', attrs: { src, alt: shortText(attrs.alt, 500) } };
					const title = shortText(attrs.title, 500);
					if (title) image.attrs = { ...image.attrs, title };
					result.push(image);
					break;
				}
				case 'text':
				case 'hardBreak': {
					// Texte posé hors d'un paragraphe : il en reçoit un.
					const content = this.inline([entry], depth + 1);
					if (content.length > 0) result.push({ type: 'paragraph', content });
					break;
				}
				default:
					// Bloc inconnu : ce qu'il contient est gardé à sa place.
					result.push(...this.blocks(entry.content, depth + 1));
			}
		}
		return result;
	}
}

function isEmptyParagraph(node: RichNode): boolean {
	return node.type === 'paragraph' && (node.content?.length ?? 0) === 0;
}

/**
 * Reconstruit un document sûr à partir de ce que l'éditeur ou l'API envoie.
 * @throws RichTextError si l'entrée n'est pas un document ou dépasse les limites.
 */
export function cleanRichDoc(input: unknown): RichDoc {
	if (!isRecord(input) || input.type !== 'doc') throw new RichTextError('Document de texte riche attendu.');
	const content = new Cleaner().blocks(input.content, 0);
	// L'éditeur garde toujours un paragraphe vide en fin de document.
	while (content.length > 0 && isEmptyParagraph(content[content.length - 1])) content.pop();
	const doc: RichDoc = { type: 'doc', content };
	if (JSON.stringify(doc).length > MAX_RICH_TEXT_CHARS) throw new RichTextError('Texte trop long.');
	return doc;
}

/** Document stocké en base : `null` s'il est absent ou illisible (l'article garde alors son texte brut). */
export function parseStoredRichDoc(raw: unknown): RichDoc | null {
	if (typeof raw !== 'string' || !raw) return null;
	try {
		return cleanRichDoc(JSON.parse(raw));
	} catch {
		return null;
	}
}

/** Texte brut d'avant l'éditeur riche : une ligne vide sépare les paragraphes, un retour simple reste un retour. */
export function plainToRichDoc(text: string): RichDoc {
	const content: RichNode[] = text
		.replace(/\r\n?/g, '\n')
		.split(/\n{2,}/)
		.map((paragraph) => paragraph.replace(/^\n+|\n+$/g, ''))
		.filter((paragraph) => paragraph.length > 0)
		.map((paragraph) => ({
			type: 'paragraph',
			content: paragraph.split('\n').flatMap((line, index): RichNode[] => {
				const parts: RichNode[] = index > 0 ? [{ type: 'hardBreak' }] : [];
				if (line) parts.push({ type: 'text', text: line });
				return parts;
			})
		}));
	return { type: 'doc', content };
}

function nodeText(node: RichNode): string {
	if (node.type === 'text') return node.text ?? '';
	if (node.type === 'hardBreak') return '\n';
	if (node.type === 'image') return '';
	const parts = (node.content ?? []).map(nodeText);
	return INLINE_PARENTS.includes(node.type) || node.type === 'codeBlock' ? parts.join('') : parts.join('\n\n');
}

/** Texte seul : résumé des listes d'articles, recherche, API et moteurs. */
export function richDocToPlain(doc: RichDoc): string {
	return doc.content
		.map(nodeText)
		.filter((block) => block.trim().length > 0)
		.join('\n\n');
}

export interface RichTextStats {
	words: number;
	characters: number;
	/** Temps de lecture, au moins une minute dès qu'il y a un mot. */
	minutes: number;
}

export function richTextStats(doc: RichDoc, locale = 'fr'): RichTextStats {
	const text = richDocToPlain(doc);
	const segments = new Intl.Segmenter(locale, { granularity: 'word' }).segment(text);
	let words = 0;
	for (const segment of segments) if (segment.isWordLike) words += 1;
	const characters = [...text.replace(/\n/g, '')].length;
	return { words, characters, minutes: words === 0 ? 0 : Math.max(1, Math.round(words / WORDS_PER_MINUTE)) };
}

function escapeHtml(value: string): string {
	return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const MARK_TAGS: Record<Exclude<RichMarkType, 'link'>, string> = {
	bold: 'strong',
	italic: 'em',
	underline: 'u',
	strike: 's',
	code: 'code'
};

function renderText(node: RichNode): string {
	let html = escapeHtml(node.text ?? '');
	// Le code d'abord : il se place au plus près du texte.
	const marks = [...(node.marks ?? [])].sort((a, b) => Number(b.type === 'code') - Number(a.type === 'code'));
	for (const mark of marks) {
		if (mark.type === 'link') {
			const href = safeLinkHref(mark.attrs?.href);
			if (!href) continue;
			const external = /^https?:\/\//i.test(href);
			html = `<a href="${escapeHtml(href)}"${external ? ' target="_blank" rel="noopener noreferrer"' : ''}>${html}</a>`;
		} else {
			html = `<${MARK_TAGS[mark.type]}>${html}</${MARK_TAGS[mark.type]}>`;
		}
	}
	return html;
}

function renderNode(node: RichNode): string {
	const children = () => (node.content ?? []).map(renderNode).join('');
	switch (node.type) {
		case 'text':
			return renderText(node);
		case 'hardBreak':
			return '<br>';
		case 'paragraph':
			return `<p>${children()}</p>`;
		case 'heading': {
			const level = HEADING_LEVELS.find((allowed) => allowed === node.attrs?.level) ?? HEADING_LEVELS[0];
			return `<h${level}>${children()}</h${level}>`;
		}
		case 'bulletList':
			return `<ul>${children()}</ul>`;
		case 'orderedList': {
			const start = Number(node.attrs?.start ?? 1);
			return `<ol${Number.isInteger(start) && start > 1 ? ` start="${start}"` : ''}>${children()}</ol>`;
		}
		case 'listItem':
			return `<li>${children()}</li>`;
		case 'blockquote':
			return `<blockquote>${children()}</blockquote>`;
		case 'codeBlock':
			return `<pre><code>${escapeHtml((node.content ?? []).map((child) => child.text ?? '').join(''))}</code></pre>`;
		case 'horizontalRule':
			return '<hr>';
		case 'image': {
			const src = safeImageSrc(node.attrs?.src);
			if (!src) return '';
			const title = typeof node.attrs?.title === 'string' && node.attrs.title ? ` title="${escapeHtml(node.attrs.title)}"` : '';
			return `<img src="${escapeHtml(src)}" alt="${escapeHtml(String(node.attrs?.alt ?? ''))}"${title} loading="lazy" decoding="async">`;
		}
	}
}

/** HTML du corps de l'article. Le document est renettoyé avant d'être rendu. */
export function renderRichText(doc: RichDoc): string {
	return cleanRichDoc(doc).content.map(renderNode).join('');
}

export function isRichDocEmpty(doc: RichDoc): boolean {
	return doc.content.every(isEmptyParagraph);
}

/**
 * HTML de la mise en forme d'un paragraphe de page (`contentDoc` du widget Text), ou '' s'il n'y en a
 * pas, s'il est vide ou illisible : le widget affiche alors son texte brut.
 */
export function textBlockHtml(doc: unknown): string {
	if (!doc) return '';
	try {
		const clean = cleanRichDoc(doc);
		return isRichDocEmpty(clean) ? '' : renderRichText(clean);
	} catch {
		return '';
	}
}

/** Vrai si le document porte autre chose que des paragraphes de texte simple (marques, listes…). */
export function richDocHasFormatting(doc: RichDoc): boolean {
	const formatted = (node: RichNode): boolean =>
		(node.marks?.length ?? 0) > 0 ||
		!['paragraph', 'text', 'hardBreak'].includes(node.type) ||
		(node.content ?? []).some(formatted);
	return doc.content.some(formatted);
}
