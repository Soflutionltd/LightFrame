/**
 * LIGHTFRAME — Détection et insertion automatique du bloc `LanguageSwitcher` dans un header FSE.
 */
import type { Block } from '#lib/types/widget.js';

/** Vrai si l'arbre de blocs contient déjà un bloc `LanguageSwitcher`. */
export function hasLanguageSwitcherBlock(blocks: readonly Block[]): boolean {
	for (const block of blocks) {
		if (block.component === 'LanguageSwitcher') return true;
		if (block.children?.length && hasLanguageSwitcherBlock(block.children)) return true;
	}
	return false;
}

/** Crée un bloc `LanguageSwitcher` par défaut (menu déroulant avec drapeaux en haut à droite). */
export function createDefaultLanguageSwitcherBlock(id = `lang-${crypto.randomUUID().slice(0, 8)}`): Block {
	return {
		id,
		component: 'LanguageSwitcher',
		props: {
			style: 'dropdown',
			showFlags: true,
			labelMode: 'code',
			align: 'right',
			borderRadius: '999px'
		},
		styles: {}
	};
}

/**
 * Insère un bloc `LanguageSwitcher` par défaut dans un header FSE s'il n'en contient pas encore.
 * Privilégie le conteneur contenant `NavMenu` (ou `SiteLogo`), afin qu'il s'aligne naturellement
 * dans la barre de navigation horizontale tout en restant déplaçable dans le builder.
 */
export function injectLanguageSwitcherIntoHeader(blocks: readonly Block[]): { blocks: Block[]; inserted: boolean } {
	if (hasLanguageSwitcherBlock(blocks)) {
		return { blocks: structuredClone(blocks) as Block[], inserted: false };
	}
	const cloned = structuredClone(blocks) as Block[];
	const switcher = createDefaultLanguageSwitcherBlock();

	const insertNear = (list: Block[], targetComponent: string): boolean => {
		for (const block of list) {
			if (block.children?.length) {
				const idx = block.children.findIndex((child) => child.component === targetComponent);
				if (idx >= 0) {
					block.children.splice(idx + 1, 0, switcher);
					return true;
				}
				if (insertNear(block.children, targetComponent)) return true;
			}
		}
		return false;
	};

	if (insertNear(cloned, 'NavMenu') || insertNear(cloned, 'SiteLogo')) {
		return { blocks: cloned, inserted: true };
	}

	// Si le header est un unique conteneur racine (Section / Container), insérer dedans.
	if (cloned.length === 1 && cloned[0].children) {
		cloned[0].children.push(switcher);
		return { blocks: cloned, inserted: true };
	}

	cloned.push(switcher);
	return { blocks: cloned, inserted: true };
}
