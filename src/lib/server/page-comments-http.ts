/**
 * LIGHTFRAME — Commentaires de page côté routes : message lisible pour chaque refus, et annonce
 * aux éditeurs ouverts après chaque changement.
 */
import { error } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages.js';
import { announceComments } from '#lib/server/collab/rooms.js';
import { CommentRefused, MAX_COMMENT_LENGTH } from './page-comments.js';

/** Transforme un refus du module en réponse 4xx ; toute autre erreur repart telle quelle. */
export function throwCommentRefusal(err: unknown): never {
	if (!(err instanceof CommentRefused)) throw err;
	if (err.reason === 'empty') throw error(400, m.cmt_err_empty());
	if (err.reason === 'too_long') throw error(400, m.cmt_err_too_long({ max: MAX_COMMENT_LENGTH }));
	if (err.reason === 'page_full') throw error(409, m.cmt_err_page_full());
	throw error(404, m.cmt_err_unknown_thread());
}

/** Les éditeurs ouverts relisent la liste. Une salle injoignable ne fait pas échouer l'écriture, déjà faite. */
export async function commentsChanged(pageId: string): Promise<void> {
	await announceComments(pageId).catch(() => false);
}
