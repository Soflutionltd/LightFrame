/**
 * LIGHTFRAME — Contenu multilingue : corps d'un article.
 *
 * Chaque paragraphe, titre ou élément de liste devient un texte à traduire. Sa mise en forme
 * (gras, lien…) y est remplacée par des repères numérotés, `<1>…</1>` : la traduction rend les
 * mêmes repères, et le paragraphe est reconstruit avec les marques d'origine. Aucune balise de la
 * traduction n'arrive donc dans la page ; une traduction aux repères faux est écartée.
 */
import type { RichDoc, RichMark, RichNode } from '#lib/utils/rich-text.js';
import { isTranslatable, pick, textHash, type Segment, type TranslationLookup } from './strings.js';

/** Nœuds dont le contenu direct est du texte en ligne. Le code ne se traduit pas. */
const TEXT_HOLDERS = new Set(['paragraph', 'heading']);
const BREAK = '<br/>';

interface Encoded {
	text: string;
	/** Marques de chaque repère, dans l'ordre de leur numéro (le repère 1 est à l'indice 0). */
	marks: RichMark[][];
}

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unescape = (text: string) => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

function encode(children: RichNode[]): Encoded {
	const marks: RichMark[][] = [];
	const known = new Map<string, number>();
	let text = '';
	for (const child of children) {
		if (child.type === 'hardBreak') {
			text += BREAK;
		} else if (child.type === 'text' && typeof child.text === 'string') {
			if (!child.marks?.length) {
				text += escape(child.text);
				continue;
			}
			const signature = JSON.stringify(child.marks);
			let number = known.get(signature);
			if (number === undefined) {
				marks.push(child.marks);
				number = marks.length;
				known.set(signature, number);
			}
			text += `<${number}>${escape(child.text)}</${number}>`;
		}
	}
	return { text, marks };
}

/** Reconstruit le contenu en ligne ; null si les repères de la traduction ne sont pas ceux de l'original. */
function decode(translated: string, source: Encoded): RichNode[] | null {
	const nodes: RichNode[] = [];
	const used = new Set<number>();
	const token = /<br\s*\/?>|<(\d+)>([\s\S]*?)<\/\1>|[^<]+|</g;
	let consumed = 0;
	for (const match of translated.matchAll(token)) {
		if (match.index !== consumed) return null;
		consumed += match[0].length;
		if (match[0] === '<') return null;
		if (/^<br/.test(match[0])) {
			nodes.push({ type: 'hardBreak' });
		} else if (match[1] !== undefined) {
			const number = Number(match[1]);
			const marks = source.marks[number - 1];
			if (!marks || /<\d+>|<br/.test(match[2])) return null;
			used.add(number);
			if (match[2]) nodes.push({ type: 'text', text: unescape(match[2]), marks });
		} else {
			nodes.push({ type: 'text', text: unescape(match[0]) });
		}
	}
	if (consumed !== translated.length || used.size !== source.marks.length) return null;
	const breaks = (text: string) => text.split(/<br\s*\/?>/).length;
	return breaks(translated) === breaks(source.text) ? nodes : null;
}

type Visit = (key: string, text: string, format: Segment['format'], write: (value: string) => boolean) => void;

function visit(nodes: RichNode[], path: string, each: Visit) {
	nodes.forEach((node, index) => {
		const at = path ? `${path}.${index}` : String(index);
		if (node.type === 'image') {
			for (const name of ['alt', 'title'] as const) {
				const value = node.attrs?.[name];
				if (isTranslatable(value)) {
					each(`d:${at}@${name}`, value, 'plain', (next) => {
						node.attrs = { ...node.attrs, [name]: next };
						return true;
					});
				}
			}
		} else if (TEXT_HOLDERS.has(node.type) && node.content) {
			const encoded = encode(node.content);
			if (isTranslatable(encoded.text.replace(/<[^>]+>/g, ''))) {
				each(`d:${at}`, encoded.text, 'marked', (next) => {
					const rebuilt = decode(next, encoded);
					if (!rebuilt) return false;
					node.content = rebuilt;
					return true;
				});
			}
		} else if (node.content) {
			visit(node.content, at, each);
		}
	});
}

/**
 * Textes traduisibles d'un document mis en forme : corps d'un article, ou paragraphe d'une page
 * (`prefix` place alors ses clés sous celle du bloc).
 */
export function richSegments(doc: RichDoc, prefix = ''): Segment[] {
	const found: Segment[] = [];
	visit(structuredClone(doc.content), '', (key, text, format) => found.push({ key: prefix + key, text, format, strict: true }));
	return found;
}

/** Document dans la langue demandée ; un paragraphe sans traduction valide garde son texte d'origine. */
export function translateRich(doc: RichDoc, lookup: TranslationLookup, prefix = ''): RichDoc {
	const copy = structuredClone(doc);
	visit(copy.content, '', (key, text, _format, write) => {
		const value = pick({ key: prefix + key, text, strict: true }, lookup);
		if (value !== undefined) write(value);
	});
	return copy;
}

/** Vrai si une traduction reçue respecte les repères de mise en forme de son original. */
export function isValidMarked(source: string, translated: string): boolean {
	const marks: RichMark[][] = [];
	for (const match of source.matchAll(/<(\d+)>/g)) marks[Number(match[1]) - 1] = [];
	return decode(translated, { text: source, marks }) !== null;
}

export { textHash };
