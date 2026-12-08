/**
 * LIGHTFRAME UPDATE RELAY — Client API Cloudflare (Direct Upload Workers + D1).
 * Miroir sans dépendance de src/lib/server/self-update/cloudflare.ts pour Node 24 ESM.
 */

import { Buffer } from 'node:buffer';

const API = 'https://api.cloudflare.com/client/v4';

export class CloudflareApiError extends Error {
	/** @param {number} status @param {string} detail */
	constructor(status, detail) {
		super(detail);
		this.name = 'CloudflareApiError';
		this.status = status;
	}
}

/**
 * @template T
 * @param {typeof fetch} fetcher
 * @param {string} url
 * @param {RequestInit} init
 * @param {string} token
 * @returns {Promise<{ result: T, status: number }>}
 */
async function call(fetcher, url, init, token) {
	const response = await fetcher(url, {
		...init,
		headers: { ...init.headers, authorization: `Bearer ${token}` }
	});
	const body = await response.json().catch(() => null);
	if (!response.ok || !body?.success) {
		const detail =
			body?.errors?.map((e) => `${e.code} ${e.message}`).join(' ; ') || `réponse ${response.status}`;
		throw new CloudflareApiError(response.status, detail);
	}
	return { result: body.result, status: response.status };
}

/** @param {{ accountId: string, workerName: string }} target @param {string} path */
function scriptUrl(target, path) {
	return `${API}/accounts/${target.accountId}/workers/scripts/${encodeURIComponent(target.workerName)}${path}`;
}

/** @param {{ accountId: string, workerName: string, token: string }} target @param {typeof fetch} fetcher */
export async function workerBindings(target, fetcher) {
	const { result } = await call(fetcher, scriptUrl(target, '/settings'), {}, target.token);
	return result.bindings ?? [];
}

/** @param {{ accountId: string, workerName: string, token: string }} target @param {typeof fetch} fetcher */
export async function activeVersionId(target, fetcher) {
	const { result } = await call(fetcher, scriptUrl(target, '/deployments'), {}, target.token);
	const versions = result.deployments?.[0]?.versions ?? [];
	return versions.length === 1 && versions[0].percentage === 100 ? versions[0].version_id : null;
}

/** @param {{ accountId: string, workerName: string, token: string }} target @param {string} databaseId @param {string} sql @param {typeof fetch} fetcher */
export async function queryDatabase(target, databaseId, sql, fetcher) {
	await call(
		fetcher,
		`${API}/accounts/${target.accountId}/d1/database/${databaseId}/query`,
		{ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sql }) },
		target.token
	);
}

/**
 * @param {{ accountId: string, workerName: string, token: string }} target
 * @param {Array<{ path: string, size: number, hash: string, type: string }>} assets
 * @param {(path: string) => Promise<Uint8Array>} read
 * @param {typeof fetch} fetcher
 */
export async function uploadAssets(target, assets, read, fetcher) {
	const manifest = Object.fromEntries(assets.map((asset) => [asset.path, { hash: asset.hash, size: asset.size }]));
	const { result: session } = await call(
		fetcher,
		scriptUrl(target, '/assets-upload-session'),
		{ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ manifest }) },
		target.token
	);

	const byHash = new Map(assets.map((asset) => [asset.hash, asset]));
	let completion = null;
	for (const bucket of session.buckets) {
		const form = new FormData();
		for (const hash of bucket) {
			const asset = byHash.get(hash);
			if (!asset) throw new CloudflareApiError(0, `fichier statique inconnu demandé (${hash})`);
			const content = Buffer.from(await read(asset.path)).toString('base64');
			form.append(hash, new File([content], hash, { type: asset.type }));
		}
		const { result } = await call(
			fetcher,
			`${API}/accounts/${target.accountId}/workers/assets/upload?base64=true`,
			{ method: 'POST', body: form },
			session.jwt
		);
		if (result?.jwt) completion = result.jwt;
	}
	if (session.buckets.length === 0) return session.jwt;
	if (!completion) throw new CloudflareApiError(0, 'fichiers statiques envoyés sans jeton de fin');
	return completion;
}

/**
 * @param {{ accountId: string, workerName: string, token: string }} target
 * @param {{ code: Uint8Array, compatibilityDate: string, compatibilityFlags: string[], bindings: Array<{ name: string, type: string }>, assetsJwt: string, assetsConfig: Record<string, string>, message: string }} upload
 * @param {typeof fetch} fetcher
 */
export async function uploadVersion(target, upload, fetcher) {
	const mainModule = '_worker.js';
	const metadata = {
		main_module: mainModule,
		compatibility_date: upload.compatibilityDate,
		compatibility_flags: upload.compatibilityFlags,
		bindings: upload.bindings.map((binding) =>
			binding.type === 'assets' ? { type: 'assets', name: binding.name } : { type: 'inherit', name: binding.name }
		),
		assets: { jwt: upload.assetsJwt, config: upload.assetsConfig },
		annotations: { 'workers/message': upload.message }
	};
	const form = new FormData();
	form.append('metadata', JSON.stringify(metadata));
	form.append('bindings_inherit', 'strict');
	form.append(mainModule, new File([upload.code], mainModule, { type: 'application/javascript+module' }));

	const { result } = await call(fetcher, scriptUrl(target, '/versions'), { method: 'POST', body: form }, target.token);
	return result.id;
}

/** @param {{ accountId: string, workerName: string, token: string }} target @param {string} versionId @param {string} message @param {typeof fetch} fetcher */
export async function deployVersion(target, versionId, message, fetcher) {
	await call(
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
