/**
 * LIGHTFRAME — Premier bloc qu'une écriture du brouillon a touché.
 *
 * Sert à l'aperçu en direct : il amène à l'écran ce qui vient de changer.
 */
import type { Block } from '#lib/types/index.js';

/** Champs propres d'un bloc, sans ses enfants : un conteneur ne change pas parce qu'un enfant change. */
const ownFields = (block: Block): string => JSON.stringify({ ...block, children: undefined });

function indexBlocks(blocks: Block[], into: Map<string, string>): void {
	for (const block of blocks) {
		into.set(block.id, ownFields(block));
		if (block.children?.length) indexBlocks(block.children, into);
	}
}

function firstChanged(blocks: Block[], before: Map<string, string>): string | null {
	for (const block of blocks) {
		if (before.get(block.id) !== ownFields(block)) return block.id;
		const inside = block.children?.length ? firstChanged(block.children, before) : null;
		if (inside) return inside;
	}
	return null;
}

/**
 * Identifiant du premier bloc, dans l'ordre de la page, qui est nouveau ou dont le contenu a
 * changé. `null` quand rien n'est à montrer : blocs seulement retirés ou déplacés.
 */
export function firstChangedBlockId(before: Block[], after: Block[]): string | null {
	const known = new Map<string, string>();
	indexBlocks(before, known);
	return firstChanged(after, known);
}
