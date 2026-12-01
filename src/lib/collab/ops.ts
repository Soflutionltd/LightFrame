/**
 * LIGHTFRAME — Opérations d'édition d'une page à plusieurs.
 *
 * Une page ouverte par plusieurs personnes n'est plus enregistrée d'un bloc : chaque
 * changement devient une opération, la salle de la page les ordonne et chacun les
 * applique dans le même ordre. Règles :
 *  - une opération s'applique toujours : sa cible disparue, elle ne fait rien (jamais d'erreur) ;
 *  - la rejouer ne change rien de plus (renvoi après une coupure) ;
 *  - sur une même propriété, la dernière arrivée à la salle gagne.
 * Les arbres ne sont jamais modifiés en place : ce qui ne change pas garde son identité.
 */

import type { Block } from '#lib/types/widget.js';
import type { PageSEO } from '#lib/types/page.js';

/** Ce que la salle synchronise : le contenu du brouillon et les champs de la page. */
export interface RoomDoc {
	blocks: Block[];
	title: string;
	slug: string;
	seo: PageSEO;
	is_homepage: boolean;
}

export const PAGE_FIELDS = ['title', 'slug', 'seo', 'is_homepage'] as const;
export type PageField = (typeof PAGE_FIELDS)[number];

/** Parties d'un bloc modifiables séparément ; `props` et `styles` le sont clé par clé. */
export const BLOCK_FIELDS = ['props', 'styles', 'bindings', 'responsive', 'component'] as const;
export type BlockField = (typeof BLOCK_FIELDS)[number];

export type EditOp =
	/** Sans `value` : la clé (ou la partie entière) est retirée. */
	| { t: 'set'; id: string; field: BlockField; key?: string; value?: unknown }
	| { t: 'insert'; parent: string | null; index: number; block: Block }
	| { t: 'remove'; id: string }
	/** `index` se compte une fois le bloc retiré de sa place d'origine. */
	| { t: 'move'; id: string; parent: string | null; index: number }
	| { t: 'order'; parent: string | null; ids: string[] }
	| { t: 'page'; field: PageField; value: unknown };

type SetOp = Extract<EditOp, { t: 'set' }>;

function same(a: unknown, b: unknown): boolean {
	return a === b || JSON.stringify(a) === JSON.stringify(b);
}

function findBlock(blocks: Block[], id: string): Block | null {
	for (const block of blocks) {
		if (block.id === id) return block;
		const found = block.children ? findBlock(block.children, id) : null;
		if (found) return found;
	}
	return null;
}

function hasBlock(blocks: Block[], id: string): boolean {
	return findBlock(blocks, id) !== null;
}

function subtreeIds(block: Block, into: string[] = []): string[] {
	into.push(block.id);
	for (const child of block.children ?? []) subtreeIds(child, into);
	return into;
}

function mapBlock(blocks: Block[], id: string, change: (block: Block) => Block): Block[] {
	let touched = false;
	const next = blocks.map((block) => {
		if (block.id === id) {
			const changed = change(block);
			if (changed !== block) touched = true;
			return changed;
		}
		if (block.children?.length) {
			const children = mapBlock(block.children, id, change);
			if (children !== block.children) {
				touched = true;
				return { ...block, children };
			}
		}
		return block;
	});
	return touched ? next : blocks;
}

function withoutBlock(blocks: Block[], id: string): Block[] {
	let touched = false;
	const next: Block[] = [];
	for (const block of blocks) {
		if (block.id === id) {
			touched = true;
			continue;
		}
		const children = block.children?.length ? withoutBlock(block.children, id) : block.children;
		if (children !== block.children) {
			touched = true;
			next.push({ ...block, children });
		} else {
			next.push(block);
		}
	}
	return touched ? next : blocks;
}

function clampIndex(index: number, length: number): number {
	return Number.isInteger(index) ? Math.max(0, Math.min(index, length)) : length;
}

function insertAt(blocks: Block[], parent: string | null, index: number, block: Block): Block[] {
	if (parent === null) {
		const next = [...blocks];
		next.splice(clampIndex(index, next.length), 0, block);
		return next;
	}
	return mapBlock(blocks, parent, (target) => {
		const children = [...(target.children ?? [])];
		children.splice(clampIndex(index, children.length), 0, block);
		return { ...target, children };
	});
}

function childrenOf(blocks: Block[], parent: string | null): Block[] | null {
	if (parent === null) return blocks;
	const target = findBlock(blocks, parent);
	return target ? (target.children ?? []) : null;
}

/** Ordre demandé pour les blocs listés ; un bloc absent de la liste reste derrière son voisin précédent. */
function reorder(children: Block[], ids: string[]): Block[] {
	const byId = new Map(children.map((child) => [child.id, child]));
	const listed = new Set(ids);
	const result = [...listed].map((id) => byId.get(id)).filter((child) => child !== undefined);
	let anchor: Block | null = null;
	for (const child of children) {
		if (listed.has(child.id)) {
			anchor = child;
			continue;
		}
		result.splice(anchor ? result.indexOf(anchor) + 1 : 0, 0, child);
		anchor = child;
	}
	return result.every((child, index) => child === children[index]) ? children : result;
}

function setBlockField(block: Block, change: SetOp): Block {
	const remove = !('value' in change) || change.value === undefined;
	if (change.field === 'props' || change.field === 'styles') {
		if (change.key === undefined) return block;
		const bag = (block[change.field] ?? {}) as Record<string, unknown>;
		if (remove) {
			if (!(change.key in bag)) return block;
			const { [change.key]: _removed, ...rest } = bag;
			return { ...block, [change.field]: rest };
		}
		if (change.key in bag && same(bag[change.key], change.value)) return block;
		return { ...block, [change.field]: { ...bag, [change.key]: change.value } };
	}
	if (remove) {
		if (change.field === 'component' || block[change.field] === undefined) return block;
		const { [change.field]: _removed, ...rest } = block;
		return rest as Block;
	}
	if (change.field === 'component' && typeof change.value !== 'string') return block;
	if (same(block[change.field], change.value)) return block;
	return { ...block, [change.field]: change.value };
}

/** Applique une opération. Rend le même document quand elle ne change rien. */
export function applyEdit(doc: RoomDoc, edit: EditOp): RoomDoc {
	const blocks = doc.blocks;
	let next = blocks;
	switch (edit.t) {
		case 'page':
			return same(doc[edit.field], edit.value) ? doc : { ...doc, [edit.field]: edit.value };
		case 'set':
			next = mapBlock(blocks, edit.id, (block) => setBlockField(block, edit));
			break;
		case 'insert': {
			const ids = subtreeIds(edit.block);
			if (new Set(ids).size !== ids.length || ids.some((id) => hasBlock(blocks, id))) break;
			if (edit.parent !== null && !hasBlock(blocks, edit.parent)) break;
			next = insertAt(blocks, edit.parent, edit.index, edit.block);
			break;
		}
		case 'remove':
			next = withoutBlock(blocks, edit.id);
			break;
		case 'move': {
			const block = findBlock(blocks, edit.id);
			if (!block) break;
			if (edit.parent !== null && (subtreeIds(block).includes(edit.parent) || !hasBlock(blocks, edit.parent))) break;
			const moved = insertAt(withoutBlock(blocks, edit.id), edit.parent, edit.index, block);
			const before = childrenOf(blocks, edit.parent);
			const after = childrenOf(moved, edit.parent);
			const unchanged =
				before !== null &&
				after !== null &&
				before.length === after.length &&
				before.every((child, index) => child === after[index]);
			if (!unchanged) next = moved;
			break;
		}
		case 'order': {
			const children = childrenOf(blocks, edit.parent);
			if (!children) break;
			const ordered = reorder(children, edit.ids);
			if (ordered === children) break;
			next =
				edit.parent === null
					? ordered
					: mapBlock(blocks, edit.parent, (target) => ({ ...target, children: ordered }));
			break;
		}
	}
	return next === blocks ? doc : { ...doc, blocks: next };
}

export function applyEdits(doc: RoomDoc, edits: EditOp[]): RoomDoc {
	return edits.reduce(applyEdit, doc);
}

interface Placed {
	block: Block;
	parent: string | null;
}

function indexTree(
	blocks: Block[],
	parent: string | null = null,
	into = new Map<string, Placed>()
): Map<string, Placed> {
	for (const block of blocks) {
		into.set(block.id, { block, parent });
		if (block.children) indexTree(block.children, block.id, into);
	}
	return into;
}

/** Le bloc sans ses descendants déjà connus : eux sont déplacés, pas réinsérés. */
function onlyNew(block: Block, known: Map<string, Placed>): Block {
	if (!block.children) return block;
	return {
		...block,
		children: block.children.filter((child) => !known.has(child.id)).map((child) => onlyNew(child, known))
	};
}

function fieldEdits(id: string, before: Block, after: Block): EditOp[] {
	if (before === after) return [];
	const edits: EditOp[] = [];
	if (before.component !== after.component) edits.push({ t: 'set', id, field: 'component', value: after.component });
	for (const field of ['props', 'styles'] as const) {
		const from = (before[field] ?? {}) as Record<string, unknown>;
		const to = (after[field] ?? {}) as Record<string, unknown>;
		if (from === to) continue;
		for (const key of Object.keys(to)) {
			if (!(key in from) || !same(from[key], to[key])) edits.push({ t: 'set', id, field, key, value: to[key] });
		}
		for (const key of Object.keys(from)) {
			if (!(key in to)) edits.push({ t: 'set', id, field, key });
		}
	}
	for (const field of ['bindings', 'responsive'] as const) {
		if (same(before[field], after[field])) continue;
		edits.push(after[field] === undefined ? { t: 'set', id, field } : { t: 'set', id, field, value: after[field] });
	}
	return edits;
}

/** Opérations qui mènent de `prev` à `next` : `applyEdits(prev, diffDocs(prev, next))` vaut `next`. */
export function diffDocs(prev: RoomDoc, next: RoomDoc): EditOp[] {
	const edits: EditOp[] = [];
	for (const field of PAGE_FIELDS) {
		if (!same(prev[field], next[field])) edits.push({ t: 'page', field, value: next[field] });
	}
	if (prev.blocks === next.blocks) return edits;

	const before = indexTree(prev.blocks);
	const after = indexTree(next.blocks);
	let work = prev;
	const emit = (edit: EditOp) => {
		const applied = applyEdit(work, edit);
		if (applied === work) return;
		work = applied;
		edits.push(edit);
	};

	// Un bloc retiré dont un descendant reste ailleurs dans la page ne part qu'une fois ce descendant déplacé.
	const removed = [...before].filter(
		([id, placed]) => !after.has(id) && (placed.parent === null || after.has(placed.parent))
	);
	const keepsSurvivor = (block: Block) => subtreeIds(block).some((id) => after.has(id));
	for (const [id, placed] of removed) {
		if (!keepsSurvivor(placed.block)) emit({ t: 'remove', id });
	}

	// Dans l'ordre du document : un parent est en place avant ce qu'on y met.
	const place = (blocks: Block[], parent: string | null, parentIsNew: boolean) => {
		blocks.forEach((block, index) => {
			const known = before.get(block.id);
			if (!known) {
				if (!parentIsNew) emit({ t: 'insert', parent, index, block: onlyNew(block, before) });
			} else if (known.parent !== parent) {
				emit({ t: 'move', id: block.id, parent, index });
			}
			if (block.children) place(block.children, block.id, !known);
		});
	};
	place(next.blocks, null, false);
	for (const [id, placed] of removed) {
		if (keepsSurvivor(placed.block)) emit({ t: 'remove', id });
	}

	const order = (blocks: Block[], parent: string | null) => {
		const current = childrenOf(work.blocks, parent) ?? [];
		const wanted = blocks.map((block) => block.id);
		if (current.length !== wanted.length || current.some((child, index) => child.id !== wanted[index])) {
			emit({ t: 'order', parent, ids: wanted });
		}
		for (const block of blocks) if (block.children) order(block.children, block.id);
	};
	order(next.blocks, null);

	for (const [id, placed] of after) {
		const known = before.get(id);
		if (known) for (const edit of fieldEdits(id, known.block, placed.block)) emit(edit);
	}
	return edits;
}

/**
 * Regroupe des opérations en attente d'envoi : sur une même propriété (ou un même champ
 * de page), seule la dernière valeur part, tant qu'aucune opération de structure ne les sépare.
 */
export function compactEdits(edits: EditOp[]): EditOp[] {
	const result: EditOp[] = [];
	const lastAt = new Map<string, number>();
	for (const edit of edits) {
		const slot =
			edit.t === 'set'
				? `set:${edit.id}:${edit.field}:${edit.key ?? ''}`
				: edit.t === 'page'
					? `page:${edit.field}`
					: null;
		if (slot === null) {
			lastAt.clear();
			result.push(edit);
			continue;
		}
		const at = lastAt.get(slot);
		if (at === undefined) {
			lastAt.set(slot, result.length);
			result.push(edit);
		} else {
			result[at] = edit;
		}
	}
	return result;
}

function ownFieldsSame(a: Block, b: Block): boolean {
	return (
		a.component === b.component &&
		same(a.props, b.props) &&
		same(a.styles, b.styles) &&
		same(a.bindings, b.bindings) &&
		same(a.responsive, b.responsive)
	);
}

/**
 * Rend `next` en gardant les objets de `prev` partout où rien n'a changé : l'éditeur
 * ne redessine que les blocs réellement modifiés (le curseur en cours de saisie reste en place).
 */
export function reuseBlocks(prev: Block[], next: Block[]): Block[] {
	if (prev === next) return prev;
	const known = indexTree(prev);
	const reuseList = (old: Block[] | undefined, list: Block[]): Block[] => {
		const mapped = list.map(reuse);
		if (old && old.length === mapped.length && mapped.every((block, index) => block === old[index])) return old;
		return mapped.every((block, index) => block === list[index]) ? list : mapped;
	};
	const reuse = (block: Block): Block => {
		const old = known.get(block.id)?.block;
		const children = block.children ? reuseList(old?.children, block.children) : undefined;
		if (old && children === old.children && ownFieldsSame(old, block)) return old;
		return children === block.children ? block : { ...block, children };
	};
	return reuseList(prev, next);
}

/** Identifiants de tous les blocs, descendants compris. */
export function allBlockIds(blocks: Block[]): Set<string> {
	return new Set(indexTree(blocks).keys());
}

/** Le bloc et ses ancêtres, du plus proche au plus lointain ; vide si le bloc est absent. */
export function blockLineage(blocks: Block[], id: string): string[] {
	const tree = indexTree(blocks);
	const chain: string[] = [];
	let current: string | null = tree.has(id) ? id : null;
	while (current !== null) {
		chain.push(current);
		current = tree.get(current)?.parent ?? null;
	}
	return chain;
}
