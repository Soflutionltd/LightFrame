/**
 * LIGHTFRAME — Arborescence des pages d'un site.
 *
 * Une page peut être rangée sous une autre (`parent_id`). Son adresse suit alors celle de son
 * parent : `hebergement/chambre-double` sous `hebergement`. Seul le dernier segment appartient à
 * la page ; le début de l'adresse vient toujours du parent. La page d'accueil ne prend ni parent
 * ni sous-page (son adresse est « / »).
 */

/** Profondeur maximale : page, sous-page, et ainsi de suite. */
export const MAX_PAGE_DEPTH = 5;

/** Lien d'une page vers son parent : tout ce que le parcours de l'arborescence lit. */
export interface TreeNode {
	id: string;
	parent_id?: string | null;
}

/** Ce dont l'arborescence a besoin d'une page. */
export interface TreePage {
	id: string;
	slug: string;
	is_homepage: boolean;
	parent_id?: string | null;
}

export type PageTreeRefusalReason = 'parent_missing' | 'parent_self' | 'parent_cycle' | 'parent_homepage' | 'homepage_child' | 'depth' | 'slug_taken';

/** Rangement refusé pour une raison que la personne peut corriger. */
export class PageTreeError extends Error {
	constructor(
		readonly reason: PageTreeRefusalReason,
		/** Adresse déjà prise, pour `slug_taken`. */
		readonly slug?: string
	) {
		super(`page tree refused: ${reason}${slug ? ` (${slug})` : ''}`);
		this.name = 'PageTreeError';
	}
}

/** Dernier segment d'une adresse : la part qui appartient à la page. */
export function leafSlug(slug: string): string {
	const trimmed = slug.replace(/^\/+|\/+$/g, '');
	return trimmed.slice(trimmed.lastIndexOf('/') + 1);
}

/** Adresse d'une page rangée sous `parentSlug` (ou à la racine si `null`). */
export function slugUnder(parentSlug: string | null, slug: string): string {
	const leaf = leafSlug(slug);
	return parentSlug ? `${parentSlug.replace(/^\/+|\/+$/g, '')}/${leaf}` : leaf;
}

/** Début d'adresse imposé par le parent, avec la barre finale (`hebergement/`), vide à la racine. */
export function parentPrefix(page: Pick<TreePage, 'slug' | 'parent_id'>): string {
	if (!page.parent_id) return '';
	const trimmed = page.slug.replace(/^\/+|\/+$/g, '');
	const cut = trimmed.lastIndexOf('/');
	return cut < 0 ? '' : trimmed.slice(0, cut + 1);
}

/** Descendants d'une page (enfants, petits-enfants…), parents avant enfants. */
export function descendantsOf<P extends TreeNode>(pages: P[], id: string): P[] {
	const byParent = childrenByParent(pages);
	const out: P[] = [];
	const queue = [id];
	const seen = new Set<string>([id]);
	while (queue.length > 0) {
		const current = queue.shift() as string;
		for (const child of byParent.get(current) ?? []) {
			// Une boucle dans des données abîmées ne fait pas tourner la lecture sans fin.
			if (seen.has(child.id)) continue;
			seen.add(child.id);
			out.push(child);
			queue.push(child.id);
		}
	}
	return out;
}

/** Niveau d'une page : 1 à la racine. */
export function depthOf(pages: TreeNode[], id: string): number {
	const byId = new Map(pages.map((page) => [page.id, page]));
	let depth = 1;
	let current = byId.get(id)?.parent_id ?? null;
	const seen = new Set<string>([id]);
	while (current && !seen.has(current)) {
		seen.add(current);
		depth += 1;
		current = byId.get(current)?.parent_id ?? null;
	}
	return depth;
}

/** Hauteur du sous-arbre d'une page : 1 sans sous-page. */
function subtreeHeight(pages: TreeNode[], id: string): number {
	const byParent = childrenByParent(pages);
	const walk = (current: string, seen: Set<string>): number => {
		let height = 1;
		for (const child of byParent.get(current) ?? []) {
			if (seen.has(child.id)) continue;
			seen.add(child.id);
			height = Math.max(height, 1 + walk(child.id, seen));
		}
		return height;
	};
	return walk(id, new Set([id]));
}

/**
 * Vérifie que `pageId` peut être rangée sous `parentId` (`null` = racine). Lève `PageTreeError`.
 * `pages` : toutes les pages du site.
 */
export function assertParentAllowed(pages: TreePage[], pageId: string | null, parentId: string | null, isHomepage: boolean): void {
	if (!parentId) return;
	if (isHomepage) throw new PageTreeError('homepage_child');
	if (parentId === pageId) throw new PageTreeError('parent_self');
	const parent = pages.find((page) => page.id === parentId);
	if (!parent) throw new PageTreeError('parent_missing');
	if (parent.is_homepage) throw new PageTreeError('parent_homepage');
	if (pageId && descendantsOf(pages, pageId).some((page) => page.id === parentId)) throw new PageTreeError('parent_cycle');
	const height = pageId ? subtreeHeight(pages, pageId) : 1;
	if (depthOf(pages, parentId) + height > MAX_PAGE_DEPTH) throw new PageTreeError('depth');
}

function childrenByParent<P extends TreeNode>(pages: P[]): Map<string, P[]> {
	const ids = new Set(pages.map((page) => page.id));
	const map = new Map<string, P[]>();
	for (const page of pages) {
		if (!page.parent_id || !ids.has(page.parent_id)) continue;
		const list = map.get(page.parent_id) ?? [];
		list.push(page);
		map.set(page.parent_id, list);
	}
	return map;
}

/**
 * Nouvelles adresses des descendants de `id` quand cette page disparaît : ses sous-pages
 * remontent sous `newParentSlug` (`null` = racine) et leur branche suit.
 */
export function slugsAfterRemoval<P extends TreePage>(pages: P[], id: string, newParentSlug: string | null): Map<string, string> {
	const byParent = childrenByParent(pages);
	const moved = new Map<string, string>();
	const walk = (parentId: string, parentSlug: string | null) => {
		for (const child of byParent.get(parentId) ?? []) {
			if (moved.has(child.id) || child.id === id) continue;
			const slug = slugUnder(parentSlug, child.slug);
			moved.set(child.id, slug);
			walk(child.id, slug);
		}
	};
	walk(id, newParentSlug);
	return moved;
}

/** Ligne de l'arborescence affichée : la page, son niveau (0 à la racine) et ses sous-pages. */
export interface TreeRow<P> {
	page: P;
	depth: number;
	childCount: number;
}

/**
 * Pages dans l'ordre de l'arborescence : chaque page suivie de ses sous-pages. Racines et
 * sous-pages gardent l'ordre de `compare` (page d'accueil d'abord, puis par titre en général).
 * Une page dont le parent n'existe plus est montrée à la racine.
 */
export function treeRows<P extends TreeNode>(pages: P[], compare: (a: P, b: P) => number): TreeRow<P>[] {
	const ids = new Set(pages.map((page) => page.id));
	const byParent = childrenByParent(pages);
	const roots = pages.filter((page) => !page.parent_id || !ids.has(page.parent_id)).sort(compare);
	const out: TreeRow<P>[] = [];
	const seen = new Set<string>();
	const visit = (page: P, depth: number) => {
		if (seen.has(page.id)) return;
		seen.add(page.id);
		const children = [...(byParent.get(page.id) ?? [])].sort(compare);
		out.push({ page, depth, childCount: children.length });
		for (const child of children) visit(child, depth + 1);
	};
	for (const root of roots) visit(root, 0);
	// Pages prises dans une boucle (données abîmées) : montrées à la racine plutôt que perdues.
	for (const page of pages) if (!seen.has(page.id)) visit(page, 0);
	return out;
}
