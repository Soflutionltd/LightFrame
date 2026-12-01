/**
 * LIGHTFRAME — Texte d'une erreur de sauvegarde, dans la langue de l'affichage.
 *
 * L'historique garde `@code|détail` pour une erreur connue (src/lib/server/backup/errors.ts) et
 * le message brut pour le reste (réponse d'un service tiers, erreur de la base).
 */
import { m } from '#lib/paraglide/messages.js';

export function backupErrorText(error: string): string {
	if (!error.startsWith('@')) return error;
	const split = error.indexOf('|');
	const code = error.slice(1, split < 0 ? undefined : split);
	const detail = split < 0 ? '' : error.slice(split + 1);
	switch (code) {
		case 'busy':
			return m.bk_err_busy();
		case 'foreign_site':
			return m.bk_err_foreign();
		case 'no_db':
		case 'no_bucket':
			return m.bk_unavailable();
		case 'no_s3':
			return m.bk_err_no_s3();
		case 'no_secret':
			return m.bk_err_no_secret();
		case 'secret_unreadable':
			return m.bk_err_secret_unreadable();
		case 'endpoint':
			return m.bk_err_endpoint();
		case 's3_refused':
			return m.bk_err_s3_refused({ detail });
		case 'incomplete':
			return m.bk_err_incomplete({ item: detail });
		case 'not_backup':
			return m.bk_err_not_backup();
		case 'newer_version':
			return m.bk_err_newer_version();
		case 'guard_failed':
			return m.bk_err_guard_failed({ reason: backupErrorText(detail) });
		case 'stalled':
			return m.bk_err_stalled();
		case 'upload_incomplete':
			return m.bk_err_upload_incomplete({ count: Number(detail) });
		case 'cancelled':
			return m.bk_err_cancelled();
		default:
			return m.bk_err_internal({ detail });
	}
}
