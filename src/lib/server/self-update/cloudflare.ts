/**
 * LIGHTFRAME — Appels à l'API de Cloudflare pour qu'une instance auto-hébergée installe une
 * version sur son propre Worker.
 *
 * Même parcours que `wrangler deploy` : envoi des fichiers statiques (manifeste, fichiers,
 * jeton de fin), envoi d'une version qui reprend les liaisons de la précédente, puis
 * déploiement à 100 %. Le jeton est celui de la personne (« Workers Scripts : modification »
 * et « D1 : modification » sur son compte), posé en secret sur le Worker.
 * https://developers.cloudflare.com/workers/static-assets/direct-upload/
 */

import { Buffer } from 'node:buffer';

const API = 'https://api.cloudflare.com/client/v4';

export interface CloudflareTarget {
	accountId: string;
	workerName: string;
	token: string;
}

export interface ReleaseAsset {
	path: string;
	size: number;
	hash: string;
	type: string;
}

export interface WorkerBinding {
	name: string;
	type: string;
	/** Identifiant de la base, pour une liaison D1. */
	id?: string;
}

export type Fetcher = typeof fetch;

export class CloudflareApiError extends Error {
	constructor(
		readonly status: number,
		detail: string
	) {
		super(detail);
		this.name = 'CloudflareApiError';
	}
}

interface Envelope<T> {
	success: boolean;
	result: T;
	errors?: Array<{ code: number; message: string }> | null;
}

async function call<T>(fetcher: Fetcher, url: string, init: RequestInit, token: string): Promise<{ result: T; status: number }> {
	const response = await fetcher(url, { ...init, headers: { ...init.headers, authorization: `Bearer ${token}` } });
	const body = (await response.json().catch(() => null)) as Envelope<T> | null;
	if (!response.ok || !body?.success) {
		const detail = body?.errors?.map((error) => `${error.code} ${error.message}`).join(' ; ') || `réponse ${response.status}`;
		throw new CloudflareApiError(response.status, detail);
	}
	return { result: body.result, status: response.status };
}

function scriptUrl(target: CloudflareTarget, path: string): string {
	return `${API}/accounts/${target.accountId}/workers/scripts/${encodeURIComponent(target.workerName)}${path}`;
}

/** Liaisons de la version en ligne : elles sont reprises telles quelles par la nouvelle. */
export async function workerBindings(target: CloudflareTarget, fetcher: Fetcher): Promise<WorkerBinding[]> {
	const { result } = await call<{ bindings?: WorkerBinding[] }>(fetcher, scriptUrl(target, '/settings'), {}, target.token);
	return result.bindings ?? [];
}

/** Version qui reçoit tout le trafic, `null` si le déploiement en cours est partagé entre plusieurs. */
export async function activeVersionId(target: CloudflareTarget, fetcher: Fetcher): Promise<string | null> {
	const { result } = await call<{ deployments: Array<{ versions: Array<{ version_id: string; percentage: number }> }> }>(
		fetcher,
		scriptUrl(target, '/deployments'),
		{},
		target.token
	);
	const versions = result.deployments[0]?.versions ?? [];
	return versions.length === 1 && versions[0].percentage === 100 ? versions[0].version_id : null;
}

/** Exécute du SQL sur la base D1 (plusieurs instructions séparées par des points-virgules, en un lot). */
export async function queryDatabase(target: CloudflareTarget, databaseId: string, sql: string, fetcher: Fetcher): Promise<void> {
	await call<unknown>(
		fetcher,
		`${API}/accounts/${target.accountId}/d1/database/${databaseId}/query`,
		{ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sql }) },
		target.token
	);
}

/**
 * Envoie les fichiers statiques de la version et renvoie le jeton de fin à joindre à la version.
 * Cloudflare ne redemande que les fichiers qu'il n'a pas déjà (`buckets`).
 */
export async function uploadAssets(
	target: CloudflareTarget,
	assets: ReleaseAsset[],
	read: (path: string) => Promise<Uint8Array<ArrayBuffer>>,
	fetcher: Fetcher
): Promise<string> {
	const manifest = Object.fromEntries(assets.map((asset) => [asset.path, { hash: asset.hash, size: asset.size }]));
	const { result: session } = await call<{ jwt: string; buckets: string[][] }>(
		fetcher,
		scriptUrl(target, '/assets-upload-session'),
		{ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ manifest }) },
		target.token
	);

	const byHash = new Map(assets.map((asset) => [asset.hash, asset]));
	let completion: string | null = null;
	for (const bucket of session.buckets) {
		const form = new FormData();
		for (const hash of bucket) {
			const asset = byHash.get(hash);
			if (!asset) throw new CloudflareApiError(0, `fichier statique inconnu demandé (${hash})`);
			const content = Buffer.from(await read(asset.path)).toString('base64');
			form.append(hash, new File([content], hash, { type: asset.type }));
		}
		const { result } = await call<{ jwt?: string } | null>(
			fetcher,
			`${API}/accounts/${target.accountId}/workers/assets/upload?base64=true`,
			{ method: 'POST', body: form },
			session.jwt
		);
		if (result?.jwt) completion = result.jwt;
	}
	// Rien à envoyer : le jeton de session vaut jeton de fin.
	if (session.buckets.length === 0) return session.jwt;
	if (!completion) throw new CloudflareApiError(0, 'fichiers statiques envoyés sans jeton de fin');
	return completion;
}

export interface VersionUpload {
	code: Uint8Array<ArrayBuffer>;
	compatibilityDate: string;
	compatibilityFlags: string[];
	bindings: WorkerBinding[];
	assetsJwt: string;
	assetsConfig: Record<string, string>;
	message: string;
}

/** Crée une version (sans la mettre en ligne) ; renvoie son identifiant. */
export async function uploadVersion(target: CloudflareTarget, upload: VersionUpload, fetcher: Fetcher): Promise<string> {
	const mainModule = '_worker.js';
	const metadata = {
		main_module: mainModule,
		compatibility_date: upload.compatibilityDate,
		compatibility_flags: upload.compatibilityFlags,
		// Secrets, variables, D1, R2, Durable Objects… : repris de la version précédente.
		bindings: upload.bindings.map((binding) =>
			binding.type === 'assets' ? { type: 'assets', name: binding.name } : { type: 'inherit', name: binding.name }
		),
		assets: { jwt: upload.assetsJwt, config: upload.assetsConfig },
		annotations: { 'workers/message': upload.message }
	};
	const form = new FormData();
	form.append('metadata', JSON.stringify(metadata));
	// Une liaison introuvable arrête l'envoi au lieu d'être retirée en silence.
	form.append('bindings_inherit', 'strict');
	form.append(mainModule, new File([upload.code], mainModule, { type: 'application/javascript+module' }));

	const { result } = await call<{ id: string }>(fetcher, scriptUrl(target, '/versions'), { method: 'POST', body: form }, target.token);
	return result.id;
}

/** Met une version en ligne pour tout le trafic. */
export async function deployVersion(target: CloudflareTarget, versionId: string, message: string, fetcher: Fetcher): Promise<void> {
	await call<unknown>(
		fetcher,
		scriptUrl(target, '/deployments'),
		{
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({
				strategy: 'percentage',
				versions: [{ version_id: versionId, percentage: 100 }],
				annotations: { 'workers/message': message }
			})
		},
		target.token
	);
}
