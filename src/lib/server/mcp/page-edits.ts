/**
 * LIGHTFRAME — Modifications de blocs demandées par un assistant IA (outil `page_edit`),
 * traduites en opérations de la salle d'édition.
 */
import * as z from 'zod';
import { isSoundSubtree, isSoundTree } from '#lib/collab/block-tree.js';
import { allBlockIds, applyEdits, type EditOp, type RoomDoc } from '#lib/collab/ops.js';
import type { Block } from '#lib/types/widget.js';

export const MAX_PAGE_EDITS = 50;
/** Plafond de la salle pour un lot venu du serveur (`MAX_SERVER_EDITS`). */
export const MAX_ROOM_EDITS = 200;
const blockIdSchema = z.string().min(1).max(200);
const settingsSchema = z.record(z.string().min(1).max(200), z.unknown());
// Ces noms deviendraient des propriétés propres d'un réglage : un code qui les recopierait changerait le prototype d'un objet.
const FORBIDDEN_SETTINGS = new Set(['__proto__', 'constructor', 'prototype']);

export const pageEditSchema = z.discriminatedUnion('op', [
	z.object({
		op: z.literal('update'),
		block_id: blockIdSchema,
		props: settingsSchema.optional().describe('Settings to change, by name. null removes a setting. Settings you do not name are kept.'),
		styles: settingsSchema.optional().describe('Styles to change, by name (text or number). null removes a style.')
	}),
	z.object({
		op: z.literal('insert'),
		block: z.record(z.string(), z.unknown()).describe('A block { component, props, styles, children? }. An id is given to it, and to its children, when missing.'),
		parent_id: blockIdSchema.nullable().default(null).describe('Container block to put it in. null: top level of the page.'),
		index: z.number().int().min(0).max(100_000).optional().describe('Position among the children, from 0. Omitted: at the end.')
	}),
	z.object({
		op: z.literal('move'),
		block_id: blockIdSchema,
		parent_id: blockIdSchema.nullable().default(null),
		index: z.number().int().min(0).max(100_000).describe('Position among the children of the destination, counted once the block has left its place.')
	}),
	z.object({ op: z.literal('remove'), block_id: blockIdSchema.describe('Removes the block and its children.') })
]);

export type PageEdit = z.output<typeof pageEditSchema>;

/** Identifiants manquants d'un bloc à insérer, enfants compris : l'assistant n'a pas à les inventer. */
function withIds(value: unknown): unknown {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
	const block = value as Record<string, unknown>;
	return {
		...block,
		id: typeof block.id === 'string' && block.id ? block.id : crypto.randomUUID(),
		...(Array.isArray(block.children) ? { children: block.children.map(withIds) } : {})
	};
}

/** Identifiants d'un bloc et de tous ses enfants. */
function subtreeIds(block: Block, into: string[] = []): string[] {
	into.push(block.id);
	for (const child of block.children ?? []) subtreeIds(child, into);
	return into;
}

function componentsOf(block: Block, into: string[] = []): string[] {
	into.push(block.component);
	for (const child of block.children ?? []) componentsOf(child, into);
	return into;
}

function findBlock(blocks: Block[], id: string): Block | null {
	for (const block of blocks) {
		if (block.id === id) return block;
		const found = block.children ? findBlock(block.children, id) : null;
		if (found) return found;
	}
	return null;
}

export interface PlannedEdits {
	edits: EditOp[];
	/** Blocs créés, enfants compris. */
	created: string[];
	/** Composants des blocs insérés, pour que l'appelant refuse ceux qui n'existent pas. */
	components: string[];
	/** Dernier bloc touché encore présent : c'est là qu'on montre l'assistant. */
	touched: string | null;
}

/**
 * Opérations de la salle pour les demandes de l'assistant, vérifiées dans l'ordre sur une copie de
 * la page : un identifiant inconnu au moment où il est utilisé, ou déjà pris, refuse tout l'appel.
 */
export function planPageEdits(requests: PageEdit[], blocks: Block[]): PlannedEdits | { error: string } {
	let doc: RoomDoc = { blocks, title: '', slug: '', seo: {}, is_homepage: false };
	const edits: EditOp[] = [];
	const created: string[] = [];
	const components: string[] = [];
	let touched: string | null = null;
	const refused = (message: string) => ({ error: `${message} Nothing was changed. Read the page again with page_get if you are unsure.` });

	for (const [position, request] of requests.entries()) {
		const ids = allBlockIds(doc.blocks);
		const here = `Change ${position + 1} (${request.op})`;
		const batch: EditOp[] = [];
		if (request.op !== 'insert' && !ids.has(request.block_id)) return refused(`${here}: unknown block id ${request.block_id}.`);
		if ((request.op === 'insert' || request.op === 'move') && request.parent_id !== null && !ids.has(request.parent_id)) {
			return refused(`${here}: unknown parent id ${request.parent_id}.`);
		}

		if (request.op === 'update') {
			if (!request.props && !request.styles) return refused(`${here}: give props or styles.`);
			for (const [field, bag] of [['props', request.props], ['styles', request.styles]] as const) {
				for (const [key, value] of Object.entries(bag ?? {})) {
					if (FORBIDDEN_SETTINGS.has(key)) return refused(`${here}: the setting name "${key}" is not allowed.`);
					if (value === null) batch.push({ t: 'set', id: request.block_id, field, key });
					else if (field === 'styles' && typeof value !== 'string' && typeof value !== 'number') return refused(`${here}: style "${key}" must be a text or a number.`);
					else batch.push({ t: 'set', id: request.block_id, field, key, value });
				}
			}
			// Paragraphe mis en forme dans l'éditeur : un nouveau texte brut remplace sa mise en forme,
			// sinon la page continuerait d'afficher l'ancien document.
			const target = findBlock(doc.blocks, request.block_id);
			if (target?.component === 'Text' && request.props && 'content' in request.props && !('contentDoc' in request.props)) {
				batch.push({ t: 'set', id: request.block_id, field: 'props', key: 'contentDoc' });
			}
			touched = request.block_id;
		} else if (request.op === 'insert') {
			const block = withIds(request.block);
			if (!isSoundSubtree(block)) return refused(`${here}: the block is not a valid block tree ({ component, props, styles, children? }, unique ids, reasonable depth).`);
			const inserted = subtreeIds(block as Block);
			const taken = inserted.find((id) => ids.has(id));
			if (taken) return refused(`${here}: the id ${taken} is already used in this page. Leave ids out and they are created for you.`);
			batch.push({ t: 'insert', parent: request.parent_id, index: request.index ?? 100_000, block: block as Block });
			created.push(...inserted);
			components.push(...componentsOf(block as Block));
			touched = (block as Block).id;
		} else if (request.op === 'move') {
			const moved = findBlock(doc.blocks, request.block_id);
			if (moved && request.parent_id !== null && subtreeIds(moved).includes(request.parent_id)) return refused(`${here}: a block cannot be moved into itself.`);
			batch.push({ t: 'move', id: request.block_id, parent: request.parent_id, index: request.index });
			touched = request.block_id;
		} else {
			batch.push({ t: 'remove', id: request.block_id });
		}

		const before = doc;
		doc = applyEdits(doc, batch);
		if (request.op === 'insert' && doc === before) return refused(`${here}: the block could not be placed there.`);
		edits.push(...batch);
		if (edits.length > MAX_ROOM_EDITS) return refused(`Too many changes for one call (more than ${MAX_ROOM_EDITS} settings and moves). Split it into several calls.`);
	}
	if (!isSoundTree(doc.blocks)) return refused('The page would become too deep or hold too many blocks.');
	if (touched !== null && !allBlockIds(doc.blocks).has(touched)) touched = null;
	return { edits, created, components, touched };
}
