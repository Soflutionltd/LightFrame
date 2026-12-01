/**
 * LIGHTFRAME — Dossiers de la médiathèque : réponses HTTP des refus.
 */
import { error } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages.js';
import { FolderRefused, MAX_FOLDER_DEPTH, MAX_FOLDER_NAME, MAX_FOLDERS_PER_SITE, MAX_MOVED_AT_ONCE } from './media-folders.js';

/** Transforme un refus du module en réponse 4xx ; toute autre erreur repart telle quelle. */
export function throwFolderRefusal(err: unknown): never {
	if (!(err instanceof FolderRefused)) throw err;
	if (err.reason === 'name') throw error(400, m.media_folder_err_name({ max: MAX_FOLDER_NAME }));
	if (err.reason === 'duplicate') throw error(409, m.media_folder_err_duplicate());
	if (err.reason === 'depth') throw error(400, m.media_folder_err_depth({ max: MAX_FOLDER_DEPTH }));
	if (err.reason === 'limit') throw error(409, m.media_folder_err_limit({ max: MAX_FOLDERS_PER_SITE }));
	if (err.reason === 'too_many') throw error(400, m.media_folder_err_too_many({ max: MAX_MOVED_AT_ONCE }));
	throw error(404, m.media_folder_err_unknown());
}
