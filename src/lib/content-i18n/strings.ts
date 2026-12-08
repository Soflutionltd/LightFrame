/**
 * LIGHTFRAME — Contenu multilingue : textes d'une page, d'un menu ou d'un article, et leur remise
 * en place une fois traduits.
 *
 * Une page garde une seule mise en page ; chaque langue n'en change que les textes. Un texte est
 * repéré par une clé stable (bloc et propriété) et par l'empreinte de sa version d'origine :
 *   - texte simple d'un bloc : sa traduction reste affichée quand l'original change, le temps
 *     d'être refaite (l'emplacement est le même) ;
 *   - élément d'une liste ou paragraphe d'un article : repéré par sa position, il n'est repris que
 *     si l'original n'a pas changé (un élément déplacé ne reçoit pas le texte d'un autre).
 */
import type { Block } from '#lib/types/widget.js';
import { cleanRichDoc, isRichDocEmpty, richDocToPlain, type RichDoc } from '#lib/utils/rich-text.js';
import { LIST_TEXT, STRICT_PROPS, TEXT_PROPS, widgetIdOf } from './fields.js';
import { richSegments, translateRich } from './rich.js';

export interface Segment {
	key: string;
	/** Texte d'origine. */
	text: string;
	/** `marked` : texte d'article avec repères de mise en forme (`<1>…</1>`, `<br/>`). */
	format: 'plain' | 'marked';
	/** Vrai : la traduction ne vaut que pour cette version exacte de l'original. */
	strict: boolean;
}

export interface Translation {
	value: string;
	/** Empreinte de l'original au moment de la traduction. */
	sourceHash: string;
}

export type TranslationLookup = (key: string) => Translation | undefined;

/** Empreinte courte d'un texte (cyrb53) : suffit à dire si un original a changé. */
export function textHash(text: string): string {
	let high = 0xdeadbeef;
	let low = 0x41c6ce57;
	for (let index = 0; index < text.length; index += 1) {
		const code = text.charCodeAt(index);
		high = Math.imul(high ^ code, 2654435761);
		low = Math.imul(low ^ code, 1597334677);
	}
	high = Math.imul(high ^ (high >>> 16), 2246822507) ^ Math.imul(low ^ (low >>> 13), 3266489909);
	low = Math.imul(low ^ (low >>> 16), 2246822507) ^ Math.imul(high ^ (high >>> 13), 3266489909);
	return (4294967296 * (2097151 & low) + (high >>> 0)).toString(16).padStart(14, '0');
}

/** Un texte vaut d'être traduit s'il contient au moins une lettre. */
export function isTranslatable(value: unknown): value is string {
	return typeof value === 'string' && /\p{L}/u.test(value);
}

/** Traduction à afficher pour un segment, ou undefined s'il garde son texte d'origine. */
export function pick(segment: Pick<Segment, 'key' | 'text' | 'strict'>, lookup: TranslationLookup): string | undefined {
	const found = lookup(segment.key);
	if (!found || !found.value) return undefined;
	if (segment.strict && found.sourceHash !== textHash(segment.text)) return undefined;
	return found.value;
}

type Visit = (key: string, text: string, strict: boolean, write: (value: string) => void) => void;

function visitRecord(
	base: string,
	props: Record<string, unknown>,
	names: readonly string[],
	lists: Record<string, readonly string[]>,
	visit: Visit,
	strict: readonly string[] = []
) {
	for (const name of names) {
		const value = props[name];
		if (isTranslatable(value)) visit(`${base}.${name}`, value, strict.includes(name), (next) => (props[name] = next));
	}
	for (const [name, keys] of Object.entries(lists)) {
		const list = props[name];
		if (!Array.isArray(list)) continue;
		const everything = keys.includes('*');
		list.forEach((item, index) => {
			const at = `${base}.${name}[${index}]`;
			if (typeof item === 'string') {
				if (everything && isTranslatable(item)) visit(at, item, true, (next) => (list[index] = next));
				return;
			}
			if (typeof item !== 'object' || item === null) return;
			const entry = item as Record<string, unknown>;
			const wanted = everything && !keys.some((key) => key !== '*' && key in entry) ? Object.keys(entry) : keys.filter((key) => key !== '*');
			for (const key of wanted) {
				const value = entry[key];
				if (isTranslatable(value)) visit(`${at}.${key}`, value, true, (next) => (entry[key] = next));
			}
		});
	}
}

/**
 * Paragraphe mis en forme sur place (`contentDoc` du widget Text) : il se traduit paragraphe par
 * paragraphe, mise en forme gardée, sous les clés `b:<bloc>.contentDoc/d:…` ; son texte brut
 * (`content`) en est alors déduit et ne se traduit pas à part.
 */
function textDocOf(block: Block): RichDoc | null {
	if (block.component !== 'Text' || !block.props.contentDoc || block.bindings?.content) return null;
	try {
		const doc = cleanRichDoc(block.props.contentDoc);
		return isRichDocEmpty(doc) ? null : doc;
	} catch {
		return null;
	}
}

const textDocPrefix = (block: Block) => `b:${block.id}.contentDoc/`;

function visitBlocks(blocks: Block[], visit: Visit, onDoc?: (block: Block, doc: RichDoc) => void) {
	for (const block of blocks) {
		const id = widgetIdOf(block.component);
		const doc = textDocOf(block);
		if (doc) onDoc?.(block, doc);
		const names = (TEXT_PROPS[id] ?? []).filter((name) => !(doc && name === 'content'));
		const lists = LIST_TEXT[id] ?? {};
		const bound = new Set(Object.keys(block.bindings ?? {}));
		// Une propriété liée à une donnée (titre de l'article affiché) n'a pas de texte propre à traduire.
		const free = names.filter((name) => !bound.has(name));
		const strict = STRICT_PROPS[id] ?? [];
		visitRecord(`b:${block.id}`, block.props, free, lists, visit, strict);
		for (const device of ['tablet', 'mobile'] as const) {
			const variant = block.responsive?.[device]?.props;
			if (variant) visitRecord(`b:${block.id}@${device}`, variant, free, lists, visit, strict);
		}
		if (block.children) visitBlocks(block.children, visit, onDoc);
	}
}

/** Textes traduisibles d'un arbre de blocs. */
export function blockSegments(blocks: Block[]): Segment[] {
	const found: Segment[] = [];
	visitBlocks(
		structuredClone(blocks),
		(key, text, strict) => found.push({ key, text, format: 'plain', strict }),
		(block, doc) => found.push(...richSegments(doc, textDocPrefix(block)))
	);
	return found;
}

/** Copie de l'arbre de blocs avec les textes de la langue demandée ; l'original n'est pas modifié. */
export function translateBlocks(blocks: Block[], lookup: TranslationLookup): Block[] {
	const copy = structuredClone(blocks);
	visitBlocks(
		copy,
		(key, text, strict, write) => {
			const value = pick({ key, text, strict }, lookup);
			if (value !== undefined) write(value);
		},
		(block, doc) => {
			const translated = translateRich(doc, lookup, textDocPrefix(block));
			block.props.contentDoc = translated;
			block.props.content = richDocToPlain(translated);
		}
	);
	return copy;
}

export interface MenuNode {
	id: string;
	label: string;
	url: string;
	children?: MenuNode[];
}

function visitMenu(items: MenuNode[], visit: Visit) {
	for (const item of items) {
		if (isTranslatable(item.label)) visit(`m:${item.id}.label`, item.label, false, (next) => (item.label = next));
		if (item.children) visitMenu(item.children, visit);
	}
}

export function menuSegments(items: MenuNode[]): Segment[] {
	const found: Segment[] = [];
	visitMenu(structuredClone(items), (key, text, strict) => found.push({ key, text, format: 'plain', strict }));
	return found;
}

export function translateMenu<T extends MenuNode>(items: T[], lookup: TranslationLookup): T[] {
	const copy = structuredClone(items);
	visitMenu(copy, (key, text, strict, write) => {
		const value = pick({ key, text, strict }, lookup);
		if (value !== undefined) write(value);
	});
	return copy;
}

/** Champs simples d'un contenu (titre, description…) : `{ title: 'Accueil' }` donne la clé `f:title`. */
export function fieldSegments(fields: Record<string, unknown>): Segment[] {
	return Object.entries(fields)
		.filter((entry): entry is [string, string] => isTranslatable(entry[1]))
		.map(([name, text]) => ({ key: `f:${name}`, text, format: 'plain' as const, strict: false }));
}

export function translateField(name: string, text: string | null | undefined, lookup: TranslationLookup): string | null | undefined {
	if (!isTranslatable(text)) return text;
	return pick({ key: `f:${name}`, text, strict: false }, lookup) ?? text;
}
