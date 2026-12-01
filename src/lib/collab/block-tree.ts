/**
 * LIGHTFRAME — Contrôle d'un arbre de blocs reçu de l'extérieur (API, MCP, éditeur).
 *
 * Les opérations d'édition désignent chaque bloc par son identifiant : il doit exister
 * et être unique dans la page. Un arbre qui ne peut pas être réparé est refusé ; un
 * identifiant absent ou en double est remplacé, pour que les contenus écrits sans
 * identifiants (API, génération) restent acceptés comme avant.
 */

import type { Block } from '#lib/types/widget.js';

/** Imbrication maximale : très au-delà d'une vraie page, loin de la limite de pile. */
export const MAX_BLOCK_DEPTH = 50;
export const MAX_BLOCKS = 5_000;

export class BlockTreeError extends Error {}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

interface Options {
	/** Faux : un identifiant absent ou en double est une erreur (bloc inséré par un éditeur). */
	repairIds: boolean;
}

function check(raw: unknown, depth: number, seen: Set<string>, options: Options): Block[] {
	if (!Array.isArray(raw)) throw new BlockTreeError('Liste de blocs attendue.');
	if (depth > MAX_BLOCK_DEPTH) throw new BlockTreeError('Blocs imbriqués trop profondément.');
	return raw.map((entry) => {
		if (!isRecord(entry)) throw new BlockTreeError('Bloc illisible.');
		if (typeof entry.component !== 'string' || !entry.component) throw new BlockTreeError('Bloc sans composant.');
		if (entry.props !== undefined && !isRecord(entry.props)) throw new BlockTreeError('Propriétés de bloc illisibles.');
		if (entry.styles !== undefined && !isRecord(entry.styles)) throw new BlockTreeError('Styles de bloc illisibles.');

		let id = typeof entry.id === 'string' && entry.id.length > 0 && entry.id.length <= 200 ? entry.id : null;
		if (id === null || seen.has(id)) {
			if (!options.repairIds) throw new BlockTreeError('Identifiant de bloc absent ou en double.');
			id = crypto.randomUUID();
		}
		seen.add(id);
		if (seen.size > MAX_BLOCKS) throw new BlockTreeError('Trop de blocs dans la page.');

		const block = { ...entry, id, props: entry.props ?? {}, styles: entry.styles ?? {} } as unknown as Block;
		if (entry.children !== undefined) block.children = check(entry.children, depth + 1, seen, options);
		return block;
	});
}

/**
 * Blocs d'une page prêts à être enregistrés : identifiants présents et uniques.
 * @throws BlockTreeError si l'arbre est illisible, trop profond ou trop grand.
 */
export function normalizeBlocks(raw: unknown): Block[] {
	return check(raw, 0, new Set(), { repairIds: true });
}

/** Un bloc et ses descendants forment-ils un arbre sain, sans identifiant absent ni en double ? */
export function isSoundSubtree(block: unknown): boolean {
	try {
		check([block], 0, new Set(), { repairIds: false });
		return true;
	} catch (err) {
		if (err instanceof BlockTreeError) return false;
		throw err;
	}
}

/** La page entière tient-elle dans les bornes (profondeur, nombre de blocs, identifiants uniques) ? */
export function isSoundTree(blocks: unknown[]): boolean {
	try {
		check(blocks, 0, new Set(), { repairIds: false });
		return true;
	} catch (err) {
		if (err instanceof BlockTreeError) return false;
		throw err;
	}
}
