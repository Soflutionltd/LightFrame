/**
 * LIGHTFRAME — Contexte des sauvegardes sur l'instance : bases, bucket des médias, destinations.
 */
import { env } from 'cloudflare:workers';
import { getServerD1 } from '#lib/db/server.js';
import { BackupError } from './errors.js';
import type { BackupFile, BackupTarget } from './format.js';
import type { BackupContext, Budget, MediaBucket } from './runs.js';
import { getS3Config } from './settings.js';
import type { BatchDb } from './snapshot.js';
import { r2Store, s3Store } from './store.js';

/** L'instance ne peut pas sauvegarder : base, bucket, stockage externe ou secret absent. */
export class BackupUnavailableError extends BackupError {
	constructor(code: 'no_db' | 'no_bucket' | 'no_s3' | 'no_secret') {
		super(code);
	}
}

/** Le bucket des médias, vu par le moteur de sauvegarde. */
export function mediaBucket(bucket: R2Bucket): MediaBucket {
	return {
		async list(prefix) {
			const found: BackupFile[] = [];
			let cursor: string | undefined;
			do {
				const page = await bucket.list({ prefix, cursor, include: ['httpMetadata', 'customMetadata'] });
				for (const object of page.objects) {
					found.push({
						key: object.key,
						size: object.size,
						etag: object.etag,
						contentType: object.httpMetadata?.contentType ?? 'application/octet-stream',
						originalName: object.customMetadata?.originalName ?? ''
					});
				}
				cursor = page.truncated ? page.cursor : undefined;
			} while (cursor);
			return found;
		},
		async get(key) {
			const object = await bucket.get(key);
			return object ? { body: object.body, size: object.size } : null;
		},
		async etag(key) {
			return (await bucket.head(key))?.etag ?? null;
		},
		async put(key, body, file) {
			const siteId = key.slice(0, key.indexOf('/'));
			// R2 n'accepte un flux que s'il annonce sa taille.
			await bucket.put(key, body.pipeThrough(new FixedLengthStream(file.size)), {
				httpMetadata: { contentType: file.contentType },
				customMetadata: { originalName: file.originalName, siteId }
			});
		},
		async delete(keys) {
			for (let start = 0; start < keys.length; start += 1000) await bucket.delete(keys.slice(start, start + 1000));
		}
	};
}

export function instanceSecret(): string {
	const secret = env.BETTER_AUTH_SECRET;
	if (typeof secret !== 'string' || secret.length < 32) throw new BackupUnavailableError('no_secret');
	return secret;
}

/** Contexte de l'instance ; lève `BackupUnavailableError` sans base D1 ou sans bucket R2. */
export function backupContext(): BackupContext {
	const content = getServerD1() as BatchDb | null;
	// Sans écriture groupée, une restauration pourrait s'arrêter à moitié : D1 la fournit toujours.
	if (!content || typeof content.batch !== 'function') throw new BackupUnavailableError('no_db');
	const bucket = env.MEDIA_BUCKET;
	if (!bucket) throw new BackupUnavailableError('no_bucket');
	return {
		dbs: { content, auth: (env.AUTH_DB as BatchDb | undefined) ?? content },
		media: mediaBucket(bucket),
		async store(siteId: string, target: BackupTarget) {
			if (target === 'r2') return r2Store(bucket, siteId);
			const config = await getS3Config(content, siteId, instanceSecret());
			if (!config) throw new BackupUnavailableError('no_s3');
			return s3Store(config);
		},
		now: () => new Date()
	};
}

/** Budget d'une étape lancée depuis la page d'admin : court, pour rendre la main vite. */
export const interactiveBudget = (): Budget => ({ deadline: Date.now() + 15_000, files: 150 });

/** Budget de la tâche horaire : large, la limite de sous-requêtes de l'offre l'arrête au besoin. */
export const scheduledBudget = (): Budget => ({ deadline: Date.now() + 240_000, files: 4_000 });
