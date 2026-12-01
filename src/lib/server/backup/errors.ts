/**
 * LIGHTFRAME — Erreurs des sauvegardes.
 *
 * Une erreur connue porte un code, pas une phrase : elle est enregistrée dans l'historique par la
 * tâche horaire, sans langue, puis traduite à l'affichage (src/lib/backup-errors.ts).
 */
export type BackupErrorCode =
	| 'busy'
	| 'foreign_site'
	| 'no_db'
	| 'no_bucket'
	| 'no_s3'
	| 'no_secret'
	| 'secret_unreadable'
	| 'endpoint'
	| 's3_refused'
	| 'incomplete'
	| 'not_backup'
	| 'newer_version'
	| 'guard_failed'
	| 'stalled'
	| 'upload_incomplete'
	| 'cancelled'
	| 'internal';

export class BackupError extends Error {
	constructor(
		readonly code: BackupErrorCode,
		/** Précision propre au cas : fichier manquant, réponse du stockage externe, cause d'origine. */
		readonly detail = ''
	) {
		super(detail ? `${code}: ${detail}` : code);
	}
}

/** Forme enregistrée dans l'historique : `@code|détail` pour une erreur connue, le message sinon. */
export function encodeBackupError(cause: unknown): string {
	if (cause instanceof BackupError) return `@${cause.code}|${cause.detail}`;
	return cause instanceof Error ? cause.message : String(cause);
}
