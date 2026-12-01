/**
 * LIGHTFRAME — Commentaires : validation et forme affichée (module pur, client et serveur).
 */
import { FALLBACK_LANG, publicText } from '#lib/content-i18n/public-text.js';

export const COMMENT_LIMITS = {
	name: 80,
	email: 200,
	content: 5000,
	contentMin: 2
} as const;

export type CommentStatus = 'pending' | 'approved' | 'spam' | 'trash';
export const COMMENT_STATUSES: readonly CommentStatus[] = ['pending', 'approved', 'spam', 'trash'];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export interface CommentInput {
	name: string;
	email: string;
	content: string;
}

export interface CommentValidation {
	ok: boolean;
	errors: Partial<Record<keyof CommentInput, string>>;
	values: CommentInput;
}

/** Retire les caractères de contrôle (sauf retours à la ligne) et les espaces en trop. */
function clean(value: unknown, max: number, multiline = false): string {
	if (typeof value !== 'string') return '';
	const stripped = value.replace(multiline ? /[\u0000-\u0009\u000B-\u001F\u007F]/g : /[\u0000-\u001F\u007F]/g, '');
	return (multiline ? stripped.replace(/\n{3,}/g, '\n\n') : stripped.replace(/\s+/g, ' ')).trim().slice(0, max);
}

/** Champs saisis par le visiteur, nettoyés, et messages d'erreur dans la langue de la page. */
export function validateComment(input: Partial<Record<keyof CommentInput, unknown>>, lang: string = FALLBACK_LANG): CommentValidation {
	const values: CommentInput = {
		name: clean(input.name, COMMENT_LIMITS.name),
		email: clean(input.email, COMMENT_LIMITS.email).toLowerCase(),
		content: clean(input.content, COMMENT_LIMITS.content + 1, true)
	};
	const errors: CommentValidation['errors'] = {};
	if (values.name.length < 2) errors.name = publicText(lang, 'errName');
	if (!EMAIL_RE.test(values.email)) errors.email = publicText(lang, 'errEmail');
	if (values.content.length < COMMENT_LIMITS.contentMin) errors.content = publicText(lang, 'errCommentShort');
	else if (values.content.length > COMMENT_LIMITS.content) errors.content = publicText(lang, 'errCommentLong', { max: COMMENT_LIMITS.content });
	return { ok: Object.keys(errors).length === 0, errors, values };
}

/** Commentaire approuvé tel qu'envoyé au site public : jamais l'e-mail ni l'empreinte IP. */
export interface PublicComment {
	id: string;
	parentId: string | null;
	name: string;
	/** Réponse d'un membre du site, signalée comme telle. */
	staff: boolean;
	content: string;
	dateIso: string;
	dateLabel: string;
}

export interface CommentThread extends PublicComment {
	replies: PublicComment[];
}

/** Range les réponses sous leur commentaire ; une réponse dont le parent n'est pas affiché remonte au premier niveau. */
export function threadComments(comments: PublicComment[]): CommentThread[] {
	const roots = new Map<string, CommentThread>();
	for (const comment of comments) {
		if (!comment.parentId) roots.set(comment.id, { ...comment, replies: [] });
	}
	const threads: CommentThread[] = [...roots.values()];
	for (const comment of comments) {
		if (!comment.parentId) continue;
		const parent = roots.get(comment.parentId);
		if (parent) parent.replies.push(comment);
		else threads.push({ ...comment, parentId: null, replies: [] });
	}
	return threads.sort((a, b) => a.dateIso.localeCompare(b.dateIso));
}

/** Données des commentaires d'un article, transmises à la page publique. */
export interface PostCommentsView {
	postId: string;
	threads: CommentThread[];
	count: number;
}
