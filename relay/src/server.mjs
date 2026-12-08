/**
 * LIGHTFRAME UPDATE RELAY — Service stateless de déploiement des mises à jour officielles.
 *
 * Permet aux instances auto-hébergées sur Cloudflare Workers Free (plafonnées à 10 ms de CPU)
 * d'installer les mises à jour en un clic ET automatiquement sans rien payer :
 *  - Ne télécharge QUE les archives officielles signées Ed25519 + SHA-256 de Soflutionltd/lightframe-releases.
 *  - Met chaque archive de version en cache une seule fois sur disque.
 *  - Ne stocke JAMAIS les jetons Cloudflare : ils restent en RAM le temps du déploiement puis sont effacés.
 *  - Protège le serveur par limiteur par IP, par cible (accountId/workerName), file d'attente bornée et anti-SSRF.
 */

import { randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdir, readdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MANIFEST_URL, sha256Hex, verifyManifest } from '../../src/lib/release/manifest.js';
import { parseVersion, updateKind } from '../../src/lib/utils/semver.js';
import {
	CloudflareApiError,
	activeVersionId,
	deployVersion,
	queryDatabase,
	uploadAssets,
	uploadVersion,
	workerBindings
} from './cloudflare.mjs';
import { ZipArchive } from './zip.mjs';

const ACCOUNT_ID_RE = /^[0-9a-f]{32}$/i;
const WORKER_NAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
const MIGRATION_NAME_RE = /^[0-9]{4}_[a-z0-9_.-]+\.sql$/i;
const DURABLE_OBJECT_TAGS = ['v1-page-rooms'];

const MANIFEST_TTL_MS = 5 * 60 * 1000;
const JOB_TTL_MS = 30 * 60 * 1000;
const MAX_BODY_BYTES = 32 * 1024;
const MAX_CONCURRENCY = 5;
const MAX_QUEUE = 100;
const IP_LIMIT_PER_MIN = 20;
const TARGET_LIMIT_PER_HOUR = 3;
const HEALTH_ATTEMPTS = 6;
const HEALTH_WAIT_MS = 5_000;
const MAX_CACHED_ARCHIVES = 3;

/** Vérifie qu'une origine publique ne pointe pas vers localhost ou une IP privée (anti-SSRF). */
export function sanitizePublicOrigin(value) {
	if (typeof value !== 'string' || !value.trim()) return null;
	let parsed;
	try {
		parsed = new URL(value.trim());
	} catch {
		return null;
	}
	if (parsed.protocol !== 'https:') return null;
	const host = parsed.hostname.toLowerCase();
	if (
		host === 'localhost' ||
		host.endsWith('.local') ||
		host.endsWith('.internal') ||
		host === '0.0.0.0' ||
		host === '::1' ||
		host.startsWith('[') ||
		/^127\./.test(host) ||
		/^10\./.test(host) ||
		/^192\.168\./.test(host) ||
		/^169\.254\./.test(host) ||
		/^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
		/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host)
	) {
		return null;
	}
	return `${parsed.protocol}//${parsed.host}`;
}

/** Valide la charge utile d'une demande de mise à jour. */
export function validateUpdatePayload(raw) {
	if (!raw || typeof raw !== 'object') return { error: 'Corps JSON requis.' };
	const accountId = typeof raw.accountId === 'string' ? raw.accountId.trim() : '';
	const workerName = typeof raw.workerName === 'string' ? raw.workerName.trim() : '';
	const token = typeof raw.token === 'string' ? raw.token.trim() : '';
	const installed = typeof raw.installed === 'string' ? raw.installed.trim() : '';

	if (!ACCOUNT_ID_RE.test(accountId)) return { error: 'Identifiant de compte Cloudflare invalide.' };
	if (!WORKER_NAME_RE.test(workerName)) return { error: 'Nom de Worker invalide.' };
	if (!token || token.length > 256) return { error: 'Jeton Cloudflare manquant ou invalide.' };
	try {
		parseVersion(installed);
	} catch {
		return { error: 'Version installée invalide.' };
	}

	const appliedMigrations = Array.isArray(raw.appliedMigrations)
		? raw.appliedMigrations.filter((item) => typeof item === 'string' && MIGRATION_NAME_RE.test(item)).slice(0, 500)
		: [];
	const origin = sanitizePublicOrigin(raw.origin);

	return {
		payload: { accountId, workerName, token, installed, appliedMigrations, origin }
	};
}

function constantTimeEquals(a, b) {
	const left = Buffer.from(a);
	const right = Buffer.from(b);
	if (left.length !== right.length) return false;
	return timingSafeEqual(left, right);
}

/**
 * Crée une instance testable du relais de mise à jour.
 * @param {{
 *   cacheDir?: string,
 *   fetcher?: typeof fetch,
 *   sleep?: (ms: number) => Promise<void>,
 *   now?: () => number,
 *   manifestUrl?: string,
 *   publicKey?: string,
 *   maxConcurrency?: number,
 *   maxQueue?: number,
 *   healthAttempts?: number,
 *   healthWaitMs?: number
 * }} [options]
 */
export function createRelay(options = {}) {
	const cacheDir = options.cacheDir ?? process.env.RELAY_CACHE_DIR ?? '/tmp/lightframe-relay-cache';
	const fetcher = options.fetcher ?? fetch;
	const sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
	const now = options.now ?? (() => Date.now());
	const manifestUrl = options.manifestUrl ?? MANIFEST_URL;
	const publicKey = options.publicKey;
	const maxConcurrency = options.maxConcurrency ?? MAX_CONCURRENCY;
	const maxQueue = options.maxQueue ?? MAX_QUEUE;
	const healthAttempts = options.healthAttempts ?? HEALTH_ATTEMPTS;
	const healthWaitMs = options.healthWaitMs ?? HEALTH_WAIT_MS;

	/** @type {{ value: any, at: number } | null} */
	let manifestCache = null;
	/** @type {Map<string, Promise<ArrayBuffer>>} */
	const archiveInflight = new Map();
	/** @type {string | null} */
	let lastCachedVersion = null;

	/** @type {Map<string, { id: string, jobToken: string, targetKey: string, version: string, status: 'queued' | 'in_progress' | 'completed', conclusion: 'success' | 'failure' | null, detail?: string, createdAt: string, updatedAt: number }>} */
	const jobs = new Map();
	/** @type {Array<{ jobId: string, payload: { accountId: string, workerName: string, token: string, installed: string, appliedMigrations: string[], origin: string | null }, manifest: any }>} */
	const queue = [];
	let activeCount = 0;

	/** @type {Map<string, number[]>} */
	const ipHits = new Map();
	/** @type {Map<string, number[]>} */
	const targetHits = new Map();

	function pruneHits(map, key, windowMs) {
		const cutoff = now() - windowMs;
		const list = (map.get(key) ?? []).filter((ts) => ts > cutoff);
		if (list.length === 0) map.delete(key);
		else map.set(key, list);
		return list;
	}

	function recordHit(map, key, windowMs) {
		const list = pruneHits(map, key, windowMs);
		list.push(now());
		map.set(key, list);
	}

	function purgeExpiredJobs() {
		const cutoff = now() - JOB_TTL_MS;
		for (const [id, job] of jobs.entries()) {
			if (job.status === 'completed' && job.updatedAt < cutoff) {
				jobs.delete(id);
			}
		}
	}

	async function getLatestManifest() {
		if (manifestCache && now() - manifestCache.at < MANIFEST_TTL_MS) {
			return manifestCache.value;
		}
		const response = await fetcher(manifestUrl, { headers: { 'cache-control': 'no-cache' } });
		if (!response.ok) {
			throw new Error(`Manifeste officiel inaccessible (${response.status}).`);
		}
		const text = await response.text();
		const manifest = publicKey ? await verifyManifest(text, publicKey) : await verifyManifest(text);
		manifestCache = { value: manifest, at: now() };
		return manifest;
	}

	async function pruneDiskCache(keepName) {
		try {
			const files = (await readdir(cacheDir)).filter((f) => f.endsWith('.zip'));
			if (files.length <= MAX_CACHED_ARCHIVES) return;
			const stats = await Promise.all(
				files.map(async (name) => ({ name, mtime: (await stat(join(cacheDir, name))).mtimeMs }))
			);
			stats.sort((a, b) => b.mtime - a.mtime);
			for (const entry of stats.slice(MAX_CACHED_ARCHIVES)) {
				if (entry.name !== keepName) {
					await unlink(join(cacheDir, entry.name)).catch(() => undefined);
				}
			}
		} catch {
			// Nettoyage opportuniste uniquement.
		}
	}

	async function getVerifiedArchiveBuffer(manifest) {
		const filename = manifest.archive.name;
		const filePath = join(cacheDir, filename);

		try {
			const existing = await readFile(filePath);
			const buf = existing.buffer.slice(existing.byteOffset, existing.byteOffset + existing.byteLength);
			if (buf.byteLength === manifest.archive.size && (await sha256Hex(buf)) === manifest.archive.sha256) {
				lastCachedVersion = manifest.version;
				return buf;
			}
		} catch {
			// Pas encore en cache disque.
		}

		const inflight = archiveInflight.get(filename);
		if (inflight) return inflight;

		const downloadPromise = (async () => {
			await mkdir(cacheDir, { recursive: true });
			const response = await fetcher(manifest.archive.url);
			if (!response.ok) throw new Error(`Téléchargement de l'archive impossible (${response.status}).`);
			const buf = await response.arrayBuffer();
			if (buf.byteLength !== manifest.archive.size || (await sha256Hex(buf)) !== manifest.archive.sha256) {
				throw new Error('Empreinte SHA-256 de l’archive officielle invalide.');
			}
			const tmpPath = `${filePath}.${randomBytes(6).toString('hex')}.tmp`;
			await writeFile(tmpPath, Buffer.from(buf));
			await rename(tmpPath, filePath);
			lastCachedVersion = manifest.version;
			void pruneDiskCache(filename);
			return buf;
		})();

		archiveInflight.set(filename, downloadPromise);
		try {
			return await downloadPromise;
		} finally {
			archiveInflight.delete(filename);
		}
	}

	async function probeOrigin(origin, expectedVersion) {
		try {
			const response = await fetcher(`${origin}/api/lightframe/status`, { headers: { 'cache-control': 'no-cache' } });
			if (response.status >= 500) return 'error';
			if (!response.ok) return 'unknown';
			const body = await response.json();
			return body?.version === expectedVersion ? 'ok' : 'unknown';
		} catch {
			return 'unknown';
		}
	}

	async function executeJob(item) {
		const job = jobs.get(item.jobId);
		if (!job) return;
		job.status = 'in_progress';
		job.updatedAt = now();

		const target = {
			accountId: item.payload.accountId,
			workerName: item.payload.workerName,
			token: item.payload.token
		};

		try {
			const buffer = await getVerifiedArchiveBuffer(item.manifest);
			const archive = new ZipArchive(buffer);
			const release = JSON.parse(await archive.text('release.json'));
			if (release.product !== 'lightframe' || release.version !== item.manifest.version || !archive.has(release.worker.main)) {
				throw new Error('Archive officielle invalide (release.json incohérent).');
			}
			if ((release.durableObjectTags ?? []).join(',') !== DURABLE_OBJECT_TAGS.join(',')) {
				throw new Error('Cette version ajoute une migration Durable Objects et nécessite une réinstallation manuelle.');
			}

			const message = `LightFrame v${release.version}`;
			const bindings = await workerBindings(target, fetcher);
			const database = bindings.find((binding) => binding.name === 'AUTH_DB' && binding.type === 'd1');
			const applied = new Set(item.payload.appliedMigrations);
			const pending = (release.migrations ?? []).filter((name) => !applied.has(name));
			if (pending.length > 0 && !database?.id) {
				throw new Error('Liaison D1 AUTH_DB introuvable sur le Worker.');
			}
			for (const name of pending) {
				const sql = await archive.text(`migrations/${name}`);
				await queryDatabase(
					target,
					database.id,
					`${sql}\nINSERT INTO d1_migrations (name) VALUES ('${name.replace(/'/g, "''")}');`,
					fetcher
				);
			}

			const previous = await activeVersionId(target, fetcher);
			const assetsJwt = await uploadAssets(target, release.assets, (path) => archive.read(`assets${path}`), fetcher);
			const versionId = await uploadVersion(
				target,
				{
					code: await archive.read(release.worker.main),
					compatibilityDate: release.worker.compatibilityDate,
					compatibilityFlags: release.worker.compatibilityFlags,
					bindings,
					assetsJwt,
					assetsConfig: release.assetsConfig,
					message
				},
				fetcher
			);
			await deployVersion(target, versionId, message, fetcher);

			if (item.payload.origin) {
				let errors = 0;
				for (let attempt = 1; attempt <= healthAttempts; attempt += 1) {
					await sleep(healthWaitMs);
					const state = await probeOrigin(item.payload.origin, release.version);
					if (state === 'ok') break;
					errors = state === 'error' ? errors + 1 : 0;
				}
				if (errors >= 3 && previous) {
					await deployVersion(target, previous, `Retour automatique : ${message} répondait en erreur`, fetcher);
					throw new Error('La nouvelle version a renvoyé des erreurs 500 : retour automatique à la version précédente.');
				}
			}

			job.status = 'completed';
			job.conclusion = 'success';
			job.updatedAt = now();
		} catch (error) {
			job.status = 'completed';
			job.conclusion = 'failure';
			job.detail =
				error instanceof CloudflareApiError
					? `Cloudflare API (${error.status}) : ${error.message}`
					: error instanceof Error
						? error.message
						: String(error);
			job.updatedAt = now();
		} finally {
			// Effacement immédiat du jeton en mémoire dès la fin du travail.
			item.payload.token = '';
			target.token = '';
		}
	}

	function pumpQueue() {
		while (activeCount < maxConcurrency && queue.length > 0) {
			const next = queue.shift();
			if (!next) break;
			activeCount += 1;
			void executeJob(next).finally(() => {
				activeCount -= 1;
				pumpQueue();
			});
		}
	}

	/**
	 * Traite une requête Web standard (utilisable directement en tests et via node:http).
	 * @param {{ method: string, pathname: string, headers: Record<string, string | undefined>, ip: string, bodyText?: string }} req
	 * @returns {Promise<{ status: number, headers?: Record<string, string>, body: unknown }>}
	 */
	async function handleRequest(req) {
		purgeExpiredJobs();

		if (req.method === 'GET' && req.pathname === '/health') {
			return {
				status: 200,
				body: {
					ok: true,
					service: 'lightframe-update-relay',
					cachedVersion: lastCachedVersion,
					activeJobs: activeCount,
					queueLength: queue.length
				}
			};
		}

		if (req.method === 'GET' && req.pathname === '/latest') {
			try {
				const manifest = await getLatestManifest();
				return { status: 200, body: manifest };
			} catch (error) {
				return {
					status: 502,
					body: { error: error instanceof Error ? error.message : 'Manifeste indisponible.' }
				};
			}
		}

		if (req.method === 'GET' && req.pathname.startsWith('/jobs/')) {
			const jobId = req.pathname.slice('/jobs/'.length);
			const authHeader = req.headers.authorization ?? '';
			const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
			const job = jobs.get(jobId);
			if (!job || !bearer || !constantTimeEquals(bearer, job.jobToken)) {
				return { status: 404, body: { error: 'Tâche introuvable.' } };
			}
			return {
				status: 200,
				body: {
					id: job.id,
					version: job.version,
					status: job.status,
					conclusion: job.conclusion,
					detail: job.detail ?? null,
					createdAt: job.createdAt
				}
			};
		}

		if (req.method === 'POST' && req.pathname === '/update') {
			const recentIp = pruneHits(ipHits, req.ip, 60_000);
			if (recentIp.length >= IP_LIMIT_PER_MIN) {
				return { status: 429, headers: { 'retry-after': '60' }, body: { error: 'Trop de requêtes. Réessayez dans une minute.' } };
			}
			recordHit(ipHits, req.ip, 60_000);

			let parsedBody;
			try {
				parsedBody = JSON.parse(req.bodyText ?? '');
			} catch {
				return { status: 400, body: { error: 'JSON invalide.' } };
			}
			const validated = validateUpdatePayload(parsedBody);
			if (validated.error || !validated.payload) {
				return { status: 400, body: { error: validated.error ?? 'Requête invalide.' } };
			}

			const payload = validated.payload;
			const targetKey = `${payload.accountId.toLowerCase()}:${payload.workerName.toLowerCase()}`;
			for (const existing of jobs.values()) {
				if (existing.targetKey === targetKey && existing.status !== 'completed') {
					return { status: 409, body: { error: 'Une mise à jour est déjà en cours pour ce Worker.' } };
				}
			}

			const recentTarget = pruneHits(targetHits, targetKey, 60 * 60 * 1000);
			if (recentTarget.length >= TARGET_LIMIT_PER_HOUR) {
				return {
					status: 429,
					headers: { 'retry-after': '600' },
					body: { error: 'Limite atteinte pour ce Worker (3 tentatives par heure).' }
				};
			}

			if (queue.length >= maxQueue) {
				return {
					status: 429,
					headers: { 'retry-after': '60' },
					body: { error: 'Le relais de mise à jour est temporairement saturé. Réessayez dans une minute.' }
				};
			}

			let manifest;
			try {
				manifest = await getLatestManifest();
			} catch (error) {
				return {
					status: 502,
					body: { error: error instanceof Error ? error.message : 'Manifeste officiel indisponible.' }
				};
			}

			if (!updateKind(payload.installed, manifest.version)) {
				return { status: 200, body: { status: 'up_to_date', version: manifest.version } };
			}

			recordHit(targetHits, targetKey, 60 * 60 * 1000);

			const jobId = randomBytes(16).toString('hex');
			const jobToken = randomBytes(24).toString('base64url');
			jobs.set(jobId, {
				id: jobId,
				jobToken,
				targetKey,
				version: manifest.version,
				status: 'queued',
				conclusion: null,
				createdAt: new Date(now()).toISOString(),
				updatedAt: now()
			});
			queue.push({ jobId, payload, manifest });
			pumpQueue();

			return {
				status: 202,
				body: {
					jobId,
					jobToken,
					version: manifest.version,
					status: 'queued'
				}
			};
		}

		return { status: 404, body: { error: 'Route inconnue.' } };
	}

	return { handleRequest };
}

/** Démarre le serveur HTTP Node si ce fichier est exécuté directement. */
const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isDirectRun) {
	const port = Number(process.env.PORT ?? 8787);
	const host = process.env.HOST ?? '0.0.0.0';
	const relay = createRelay();

	const server = createServer(async (req, res) => {
		const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
		const method = req.method ?? 'GET';
		const ip =
			(typeof req.headers['cf-connecting-ip'] === 'string' && req.headers['cf-connecting-ip']) ||
			req.socket.remoteAddress ||
			'unknown';

		let bodyText = '';
		if (method === 'POST') {
			const chunks = [];
			let total = 0;
			for await (const chunk of req) {
				total += chunk.length;
				if (total > MAX_BODY_BYTES) {
					res.writeHead(413, { 'content-type': 'application/json; charset=utf-8' });
					res.end(JSON.stringify({ error: 'Requête trop volumineuse.' }));
					return;
				}
				chunks.push(chunk);
			}
			bodyText = Buffer.concat(chunks).toString('utf8');
		}

		const headers = {
			authorization: typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined
		};

		try {
			const outcome = await relay.handleRequest({ method, pathname: url.pathname, headers, ip, bodyText });
			res.writeHead(outcome.status, {
				'content-type': 'application/json; charset=utf-8',
				'cache-control': 'no-store',
				'x-content-type-options': 'nosniff',
				...(outcome.headers ?? {})
			});
			res.end(JSON.stringify(outcome.body));
		} catch {
			res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
			res.end(JSON.stringify({ error: 'Erreur interne du relais.' }));
		}
	});

	server.listen(port, host, () => {
		console.log(`[lightframe-update-relay] listening on http://${host}:${port}`);
	});
}
