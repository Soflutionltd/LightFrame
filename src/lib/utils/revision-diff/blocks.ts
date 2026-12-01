/**
 * LIGHTFRAME — Comparaison de deux versions d'une page, bloc par bloc.
 *
 * Les blocs gardent leur `id` d'une version à l'autre : on les aligne par id,
 * puis on compare leurs champs (props, styles, liaisons, variantes responsive).
 * Un bloc qui change de parent, ou qui sort de la plus longue sous-suite
 * commune de ses frères, est signalé comme déplacé.
 */

import type { Block } from '#lib/types/index.js';
import { m } from '#lib/paraglide/messages.js';
import { createInterner, lcsPairs } from './lcs';
import { diffWords, type TextDiff } from './text-diff';

export type BlockChangeKind = 'added' | 'removed' | 'modified' | 'moved';

export interface FieldChange {
	key: string;
	label: string;
	before: string;
	after: string;
	/** Comparaison mot à mot, pour les textes rédigés (au moins un espace). */
	text: TextDiff | null;
	/** Même texte visible, balises HTML différentes (gras, lien…). */
	formatOnly: boolean;
}

export interface BlockChange {
	id: string;
	component: string;
	excerpt: string;
	kind: BlockChangeKind;
	/** Bloc modifié qui a aussi changé de place. */
	moved: boolean;
	fields: FieldChange[];
}

export interface PageDiff {
	identical: boolean;
	counts: Record<BlockChangeKind, number>;
	changes: BlockChange[];
}

interface FlatBlock {
	block: Block;
	parentId: string | null;
}

/** Au-delà, on renonce à détecter les déplacements (table LCS trop grande). */
const MAX_ORDER_CELLS = 1_000_000;
const EXCERPT_KEYS = ['title', 'heading', 'text', 'content', 'label', 'name', 'subtitle', 'caption'];
const RESPONSIVE_LABELS = { tablet: m.ed_device_tablet, mobile: m.ed_device_mobile } as const;
const TAG = /<[^>]+>/g;

function flatten(blocks: readonly Block[], parentId: string | null = null, out: FlatBlock[] = []) {
	for (const block of blocks) {
		out.push({ block, parentId });
		if (block.children?.length) flatten(block.children, block.id, out);
	}
	return out;
}

function stripTags(value: string): string {
	return value.replace(TAG, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}

function hasTags(value: string): boolean {
	return /<[a-z][^>]*>/i.test(value);
}

function display(value: unknown): string {
	if (value === undefined || value === null) return '';
	if (typeof value === 'string') return hasTags(value) ? stripTags(value) : value;
	return JSON.stringify(value);
}

function excerptOf(block: Block): string {
	for (const key of EXCERPT_KEYS) {
		const value = block.props?.[key];
		if (typeof value === 'string' && value.trim()) {
			const text = stripTags(value);
			return text.length > 60 ? `${text.slice(0, 59)}…` : text;
		}
	}
	return '';
}

/** `allowProse` à false pour les valeurs CSS : elles se lisent mieux en avant / après qu'en mot à mot. */
function compareRecords(
	before: Record<string, unknown> | undefined,
	after: Record<string, unknown> | undefined,
	prefix: string,
	labelOf: (key: string) => string,
	out: FieldChange[],
	allowProse = true
): void {
	const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
	for (const key of [...keys].sort()) {
		const oldValue = before?.[key];
		const newValue = after?.[key];
		if (JSON.stringify(oldValue) === JSON.stringify(newValue)) continue;

		const oldText = display(oldValue);
		const newText = display(newValue);
		const formatOnly = oldText === newText;
		const prose = allowProse && !formatOnly && (/\s/.test(oldText) || /\s/.test(newText));
		out.push({
			key: `${prefix}.${key}`,
			label: labelOf(key),
			before: oldText,
			after: newText,
			text: prose ? diffWords(oldText, newText) : null,
			formatOnly
		});
	}
}

function compareBlock(before: Block, after: Block): FieldChange[] {
	const fields: FieldChange[] = [];
	compareRecords(before.props, after.props, 'props', (key) => key, fields);
	compareRecords(before.bindings, after.bindings, 'bindings', (key) => m.hist_field_binding({ key }), fields);
	compareRecords(before.styles, after.styles, 'styles', (key) => m.hist_field_style({ key }), fields, false);
	for (const device of ['tablet', 'mobile'] as const) {
		const label = RESPONSIVE_LABELS[device]();
		const oldVariant = before.responsive?.[device];
		const newVariant = after.responsive?.[device];
		compareRecords(oldVariant?.props, newVariant?.props, `responsive.${device}.props`, (key) => `${label} · ${key}`, fields);
		compareRecords(
			oldVariant?.styles,
			newVariant?.styles,
			`responsive.${device}.styles`,
			(key) => `${label} · style ${key}`,
			fields,
			false
		);
	}
	return fields;
}

function siblingsByParent(flat: readonly FlatBlock[]): Map<string | null, string[]> {
	const groups = new Map<string | null, string[]>();
	for (const { block, parentId } of flat) {
		const siblings = groups.get(parentId);
		if (siblings) siblings.push(block.id);
		else groups.set(parentId, [block.id]);
	}
	return groups;
}

/**
 * Ids restés dans le même ordre parmi leurs frères. Comparer frère à frère évite
 * de signaler comme déplacés les enfants d'une section qu'on a déplacée.
 */
function idsKeptInOrder(oldFlat: readonly FlatBlock[], newFlat: readonly FlatBlock[]): Set<string> {
	const oldGroups = siblingsByParent(oldFlat);
	const kept = new Set<string>();
	for (const [parentId, newSiblings] of siblingsByParent(newFlat)) {
		const oldSiblings = oldGroups.get(parentId) ?? [];
		const newSet = new Set(newSiblings);
		const oldSet = new Set(oldSiblings);
		const a = oldSiblings.filter((id) => newSet.has(id));
		const b = newSiblings.filter((id) => oldSet.has(id));
		if (a.length * b.length > MAX_ORDER_CELLS) {
			for (const id of b) kept.add(id);
			continue;
		}
		const intern = createInterner();
		for (const [i] of lcsPairs(intern(a), intern(b))) kept.add(a[i]);
	}
	return kept;
}

/** Ce qui change en passant de `before` à `after`. */
export function diffBlocks(before: readonly Block[], after: readonly Block[]): PageDiff {
	const oldFlat = flatten(before);
	const newFlat = flatten(after);
	const oldById = new Map(oldFlat.map((entry) => [entry.block.id, entry]));
	const newIds = new Set(newFlat.map((entry) => entry.block.id));

	const inOrder = idsKeptInOrder(oldFlat, newFlat);

	const changes: BlockChange[] = [];
	for (const { block, parentId } of newFlat) {
		const previous = oldById.get(block.id);
		if (!previous) {
			changes.push({ id: block.id, component: block.component, excerpt: excerptOf(block), kind: 'added', moved: false, fields: [] });
			continue;
		}
		const moved = previous.parentId !== parentId || !inOrder.has(block.id);
		const fields =
			previous.block.component === block.component
				? compareBlock(previous.block, block)
				: [
						{
							key: 'component',
							label: m.hist_field_component(),
							before: previous.block.component,
							after: block.component,
							text: null,
							formatOnly: false
						},
						...compareBlock(previous.block, block)
					];
		if (fields.length) {
			changes.push({ id: block.id, component: block.component, excerpt: excerptOf(block), kind: 'modified', moved, fields });
		} else if (moved) {
			changes.push({ id: block.id, component: block.component, excerpt: excerptOf(block), kind: 'moved', moved: true, fields: [] });
		}
	}
	for (const { block } of oldFlat) {
		if (!newIds.has(block.id)) {
			changes.push({ id: block.id, component: block.component, excerpt: excerptOf(block), kind: 'removed', moved: false, fields: [] });
		}
	}

	const counts: Record<BlockChangeKind, number> = { added: 0, removed: 0, modified: 0, moved: 0 };
	for (const change of changes) counts[change.kind]++;
	return { identical: changes.length === 0, counts, changes };
}
