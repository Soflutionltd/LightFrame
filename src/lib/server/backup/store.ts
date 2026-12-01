/**
 * LIGHTFRAME — Destinations des sauvegardes.
 *
 * Une destination range des objets sous une base propre au site : le bucket R2 de l'instance
 * (`_backups/<site>/`) ou un stockage externe compatible S3 choisi par le client.
 */
import { AwsClient } from 'aws4fetch';
import { BackupError } from './errors.js';
import { BACKUP_PREFIX, type BackupTarget } from './format.js';

export interface StoredObject {
	key: string;
	size: number;
}

export interface StoreBody {
	body: ReadableStream;
	size: number;
	contentType: string;
}

export interface BackupStore {
	readonly target: BackupTarget;
	/** Écrit un objet. Un flux doit annoncer sa taille exacte. */
	put(key: string, body: string | ReadableStream, options: { size?: number; contentType?: string; md5?: string }): Promise<void>;
	get(key: string): Promise<StoreBody | null>;
	/** Tous les objets dont la clé commence par `prefix`. */
	list(prefix: string): Promise<StoredObject[]>;
	delete(keys: string[]): Promise<void>;
}

export async function readText(store: BackupStore, key: string): Promise<string | null> {
	const found = await store.get(key);
	return found ? new Response(found.body).text() : null;
}

/** Sauvegardes dans le bucket du site, hors de portée de la route publique des médias. */
export function r2Store(bucket: R2Bucket, siteId: string): BackupStore {
	const base = `${BACKUP_PREFIX}${siteId}/`;
	return {
		target: 'r2',
		async put(key, body, { contentType, md5 }) {
			// Avec une empreinte, R2 refuse un contenu qui ne lui correspond pas.
			await bucket.put(base + key, body, { ...(contentType ? { httpMetadata: { contentType } } : {}), ...(md5 ? { md5 } : {}) });
		},
		async get(key) {
			const object = await bucket.get(base + key);
			if (!object) return null;
			return {
				body: object.body,
				size: object.size,
				contentType: object.httpMetadata?.contentType ?? 'application/octet-stream'
			};
		},
		async list(prefix) {
			const found: StoredObject[] = [];
			let cursor: string | undefined;
			do {
				const page = await bucket.list({ prefix: base + prefix, cursor });
				for (const object of page.objects) found.push({ key: object.key.slice(base.length), size: object.size });
				cursor = page.truncated ? page.cursor : undefined;
			} while (cursor);
			return found;
		},
		async delete(keys) {
			for (let start = 0; start < keys.length; start += 1000) {
				await bucket.delete(keys.slice(start, start + 1000).map((key) => base + key));
			}
		}
	};
}

export interface S3Config {
	endpoint: string;
	region: string;
	bucket: string;
	prefix: string;
	accessKeyId: string;
	secretAccessKey: string;
}

/** Adresse du stockage externe : https obligatoire, sans identifiants ni paramètres. */
export function normalizeEndpoint(value: string): string {
	let url: URL;
	try {
		url = new URL(value.trim());
	} catch {
		throw new BackupError('endpoint');
	}
	// Une adresse IP ou un nom local ne désigne pas un service de stockage public : refusés, pour
	// que l'instance ne serve pas à atteindre autre chose.
	const host = url.hostname;
	const local = /^\[|^\d+(\.\d+){3}$|^localhost$|\.localhost$|\.local$|\.internal$/i.test(host) || !host.includes('.');
	if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || local) {
		throw new BackupError('endpoint');
	}
	return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

export function normalizePrefix(value: string): string {
	return value
		.split('/')
		.map((part) => part.trim())
		.filter((part) => part && part !== '.' && part !== '..')
		.join('/');
}

const decodeXml = (text: string) =>
	text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

async function failure(action: string, response: Response): Promise<BackupError> {
	// Le corps de la réponse n'est pas repris : il vient d'un service tiers, que l'adresse saisie choisit.
	await response.body?.cancel();
	return new BackupError('s3_refused', `${action} (${response.status})`);
}

/** Stockage externe compatible S3 (adressage par chemin : `<adresse>/<bucket>/<clé>`). */
export function s3Store(config: S3Config, fetcher: typeof fetch = fetch): BackupStore {
	const client = new AwsClient({
		accessKeyId: config.accessKeyId,
		secretAccessKey: config.secretAccessKey,
		service: 's3',
		region: config.region || 'auto',
		retries: 0
	});
	const root = `${normalizeEndpoint(config.endpoint)}/${encodeURIComponent(config.bucket)}`;
	const prefix = normalizePrefix(config.prefix);
	const base = prefix ? `${prefix}/` : '';
	const objectUrl = (key: string) => `${root}/${(base + key).split('/').map(encodeURIComponent).join('/')}`;
	const send = async (url: string, init: RequestInit) => fetcher(await client.sign(url, init));

	return {
		target: 's3',
		async put(key, body, { size, contentType }) {
			const headers: Record<string, string> = {
				'content-type': contentType ?? 'application/octet-stream',
				'x-amz-content-sha256': 'UNSIGNED-PAYLOAD'
			};
			let payload: string | ReadableStream = body;
			if (typeof body !== 'string') {
				if (size === undefined) throw new BackupError('internal', `taille inconnue pour ${key}`);
				// Sans taille fixe, l'envoi partirait par morceaux, que S3 refuse.
				payload = body.pipeThrough(new FixedLengthStream(size));
			}
			const response = await send(objectUrl(key), { method: 'PUT', headers, body: payload });
			if (!response.ok) throw await failure(`PUT ${key}`, response);
			await response.body?.cancel();
		},
		async get(key) {
			const response = await send(objectUrl(key), { method: 'GET' });
			if (response.status === 404) {
				await response.body?.cancel();
				return null;
			}
			if (!response.ok || !response.body) throw await failure(`GET ${key}`, response);
			return {
				body: response.body,
				size: Number(response.headers.get('content-length') ?? 0),
				contentType: response.headers.get('content-type') ?? 'application/octet-stream'
			};
		},
		async list(listPrefix) {
			const found: StoredObject[] = [];
			let token: string | undefined;
			do {
				const query = new URLSearchParams({ 'list-type': '2', prefix: base + listPrefix });
				if (token) query.set('continuation-token', token);
				const response = await send(`${root}?${query}`, { method: 'GET' });
				if (!response.ok) throw await failure('LIST', response);
				const xml = await response.text();
				for (const entry of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
					const key = entry[1].match(/<Key>([\s\S]*?)<\/Key>/)?.[1];
					const size = entry[1].match(/<Size>(\d+)<\/Size>/)?.[1];
					if (key !== undefined) found.push({ key: decodeXml(key).slice(base.length), size: Number(size ?? 0) });
				}
				token = /<IsTruncated>true<\/IsTruncated>/.test(xml)
					? decodeXml(xml.match(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/)?.[1] ?? '')
					: undefined;
			} while (token);
			return found;
		},
		async delete(keys) {
			for (const key of keys) {
				const response = await send(objectUrl(key), { method: 'DELETE' });
				if (!response.ok && response.status !== 404) throw await failure(`DELETE ${key}`, response);
				await response.body?.cancel();
			}
		}
	};
}
