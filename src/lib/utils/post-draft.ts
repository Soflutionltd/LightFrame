/**
 * LIGHTFRAME — Brouillon d'un article en ligne (module pur, client et serveur).
 *
 * Un article en ligne se modifie dans un brouillon : le site public garde la version publiée
 * jusqu'à « Mettre à jour ». Un article qui n'est pas en ligne s'écrit directement.
 */
import type { Post } from '#lib/supabase/posts.js';
import type { RichDoc } from '#lib/utils/rich-text.js';

/** Champs qu'un brouillon remplace ; le statut et la date restent ceux de l'article. */
export const DRAFT_FIELDS = ['title', 'slug', 'content', 'content_doc', 'excerpt', 'featured_image', 'category', 'tags'] as const;
export type DraftField = (typeof DRAFT_FIELDS)[number];

export interface PostDraft {
	title?: string;
	slug?: string;
	content?: string;
	content_doc?: RichDoc | null;
	excerpt?: string;
	featured_image?: string;
	category?: string;
	tags?: string[];
}

/** Champs de brouillon d'un envoi, sans le reste. */
export function pickDraft(source: Partial<Record<DraftField, unknown>>): PostDraft {
	const draft: Record<string, unknown> = {};
	for (const field of DRAFT_FIELDS) {
		if (source[field] !== undefined) draft[field] = source[field];
	}
	return draft as PostDraft;
}

/** Article tel qu'il sera une fois le brouillon publié. */
export function withDraft<T extends Pick<Post, DraftField>>(post: T, draft: PostDraft | null | undefined): T {
	return draft ? { ...post, ...draft } : post;
}

/** Le brouillon change-t-il réellement l'article en ligne ? */
export function draftDiffers(post: Pick<Post, DraftField>, draft: PostDraft | null | undefined): boolean {
	if (!draft) return false;
	return DRAFT_FIELDS.some((field) => field in draft && JSON.stringify(draft[field] ?? null) !== JSON.stringify(post[field] ?? null));
}
