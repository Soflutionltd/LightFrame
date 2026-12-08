/**
 * LIGHTFRAME — Réglages des sauvegardes d'un site.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import { decryptSecret, encryptSecret } from './secret.js';
import { normalizeEndpoint, normalizePrefix, type S3Config } from './store.js';

/** Sauvegardes incrémentales : seuls les fichiers nouveaux ou modifiés depuis la dernière complète sont copiés. */
export type BackupFrequency = 'off' | 'hourly' | 'daily' | 'weekly';
/** Sauvegardes complètes : tous les fichiers sont recopiés. */
export type FullFrequency = 'off' | 'weekly' | 'monthly';

export const FREQUENCIES: readonly BackupFrequency[] = ['off', 'hourly', 'daily', 'weekly'];
export const FULL_FREQUENCIES: readonly FullFrequency[] = ['off', 'weekly', 'monthly'];

export interface BackupSettings {
	frequency: BackupFrequency;
	fullFrequency: FullFrequency;
	/** Sauvegardes complètes gardées, chacune avec ses incrémentales. */
	keepCount: number;
	/** Point de restauration pris avant chaque gros changement ; activé par défaut. */
	checkpointsEnabled: boolean;
	r2Enabled: boolean;
	s3Enabled: boolean;
	s3Endpoint: string;
	s3Region: string;
	s3Bucket: string;
	s3Prefix: string;
	s3AccessKeyId: string;
	/** Vrai quand une clé secrète est enregistrée ; sa valeur ne sort jamais du serveur. */
	s3HasSecret: boolean;
	notifyEmail: string;
}

type SettingsRow = {
	incremental_frequency: BackupFrequency;
	full_frequency: FullFrequency;
	keep_count: number;
	checkpoints_enabled: number;
	r2_enabled: number;
	s3_enabled: number;
	s3_endpoint: string;
	s3_region: string;
	s3_bucket: string;
	s3_prefix: string;
	s3_access_key_id: string;
	s3_secret: string;
	notify_email: string;
};

export const DEFAULT_SETTINGS: BackupSettings = {
	frequency: 'off',
	fullFrequency: 'off',
	keepCount: 7,
	checkpointsEnabled: true,
	r2Enabled: true,
	s3Enabled: false,
	s3Endpoint: '',
	s3Region: '',
	s3Bucket: '',
	s3Prefix: '',
	s3AccessKeyId: '',
	s3HasSecret: false,
	notifyEmail: ''
};

async function readRow(db: D1Like, siteId: string): Promise<SettingsRow | null> {
	return db.prepare('SELECT * FROM backup_settings WHERE site_id = ?1').bind(siteId).first<SettingsRow>();
}

export async function getBackupSettings(db: D1Like, siteId: string): Promise<BackupSettings> {
	const row = await readRow(db, siteId);
	if (!row) return DEFAULT_SETTINGS;
	return {
		frequency: row.incremental_frequency,
		fullFrequency: row.full_frequency,
		keepCount: row.keep_count,
		checkpointsEnabled: row.checkpoints_enabled !== 0,
		r2Enabled: row.r2_enabled === 1,
		s3Enabled: row.s3_enabled === 1,
		s3Endpoint: row.s3_endpoint,
		s3Region: row.s3_region,
		s3Bucket: row.s3_bucket,
		s3Prefix: row.s3_prefix,
		s3AccessKeyId: row.s3_access_key_id,
		s3HasSecret: row.s3_secret !== '',
		notifyEmail: row.notify_email
	};
}

export interface BackupSettingsInput {
	frequency: string;
	fullFrequency: string;
	keepCount: number;
	checkpointsEnabled: boolean;
	r2Enabled: boolean;
	s3Enabled: boolean;
	s3Endpoint: string;
	s3Region: string;
	s3Bucket: string;
	s3Prefix: string;
	s3AccessKeyId: string;
	/** Vide : la clé déjà enregistrée est gardée. */
	s3Secret: string;
	notifyEmail: string;
}

export class BackupSettingsError extends Error {
	constructor(readonly code: 'frequency' | 'keep' | 'endpoint' | 'bucket' | 'credentials' | 'email') {
		super(`Réglages de sauvegarde invalides : ${code}`);
	}
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BUCKET = /^[A-Za-z0-9][A-Za-z0-9._-]{1,254}$/;

export async function saveBackupSettings(
	db: D1Like,
	siteId: string,
	input: BackupSettingsInput,
	instanceSecret: string
): Promise<void> {
	if (!FREQUENCIES.some((value) => value === input.frequency)) throw new BackupSettingsError('frequency');
	if (!FULL_FREQUENCIES.some((value) => value === input.fullFrequency)) throw new BackupSettingsError('frequency');
	if (!Number.isInteger(input.keepCount) || input.keepCount < 1 || input.keepCount > 90) throw new BackupSettingsError('keep');
	const notifyEmail = input.notifyEmail.trim();
	if (notifyEmail && !EMAIL.test(notifyEmail)) throw new BackupSettingsError('email');

	const previous = await readRow(db, siteId);
	const bucket = input.s3Bucket.trim();
	const accessKeyId = input.s3AccessKeyId.trim();
	let endpoint = input.s3Endpoint.trim();
	let secret = previous?.s3_secret ?? '';
	if (input.s3Secret) secret = await encryptSecret(input.s3Secret, instanceSecret);

	if (input.s3Enabled || endpoint) {
		try {
			endpoint = normalizeEndpoint(endpoint);
		} catch {
			throw new BackupSettingsError('endpoint');
		}
	}
	if (input.s3Enabled) {
		if (!BUCKET.test(bucket)) throw new BackupSettingsError('bucket');
		if (!accessKeyId || !secret) throw new BackupSettingsError('credentials');
	}

	await db
		.prepare(
			`INSERT INTO backup_settings (site_id, frequency, incremental_frequency, full_frequency, keep_count, r2_enabled, s3_enabled, s3_endpoint, s3_region,
				s3_bucket, s3_prefix, s3_access_key_id, s3_secret, notify_email, updated_at, checkpoints_enabled)
			VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)
			ON CONFLICT (site_id) DO UPDATE SET frequency = excluded.frequency, incremental_frequency = excluded.incremental_frequency, full_frequency = excluded.full_frequency, keep_count = excluded.keep_count,
				r2_enabled = excluded.r2_enabled, s3_enabled = excluded.s3_enabled, s3_endpoint = excluded.s3_endpoint,
				s3_region = excluded.s3_region, s3_bucket = excluded.s3_bucket, s3_prefix = excluded.s3_prefix,
				s3_access_key_id = excluded.s3_access_key_id, s3_secret = excluded.s3_secret,
				notify_email = excluded.notify_email, updated_at = excluded.updated_at, checkpoints_enabled = excluded.checkpoints_enabled`
		)
		.bind(
			siteId,
			// Ancienne colonne, lue par la version précédente en cas de retour arrière : elle ne connaît pas « hourly ».
			input.frequency === 'hourly' ? 'daily' : input.frequency,
			input.frequency,
			input.fullFrequency,
			input.keepCount,
			input.r2Enabled ? 1 : 0,
			input.s3Enabled ? 1 : 0,
			endpoint,
			input.s3Region.trim(),
			bucket,
			normalizePrefix(input.s3Prefix),
			accessKeyId,
			secret,
			notifyEmail,
			new Date().toISOString(),
			input.checkpointsEnabled ? 1 : 0
		)
		.run();
}

/** Accès au stockage externe, clé déchiffrée ; null s'il n'est pas configuré. */
export async function getS3Config(db: D1Like, siteId: string, instanceSecret: string): Promise<S3Config | null> {
	const row = await readRow(db, siteId);
	if (!row || !row.s3_endpoint || !row.s3_bucket || !row.s3_access_key_id || !row.s3_secret) return null;
	return {
		endpoint: row.s3_endpoint,
		region: row.s3_region,
		bucket: row.s3_bucket,
		prefix: row.s3_prefix,
		accessKeyId: row.s3_access_key_id,
		secretAccessKey: await decryptSecret(row.s3_secret, instanceSecret)
	};
}

/** Points de restauration automatiques : activés tant que le site ne les a pas coupés. */
export async function checkpointsEnabled(db: D1Like, siteId: string): Promise<boolean> {
	const row = await db.prepare('SELECT checkpoints_enabled FROM backup_settings WHERE site_id = ?1').bind(siteId).first<{ checkpoints_enabled: number }>();
	return row ? row.checkpoints_enabled !== 0 : true;
}
