/**
 * LIGHTFRAME — Ed25519 cryptographic attestation for extension manifests.
 *
 * Uses standard Web Crypto API (`Ed25519`, zero dependencies), portable across Cloudflare Workers
 * and Node.js. A valid signature cryptographically binds the extension id, version, mode, author,
 * permissions, public routes, AI endpoints, and real UTC release timestamp (`signedAt` === `updatedAt`).
 * Any manual tampering with version, permissions, or date immediately invalidates the signature.
 */
import { RELEASE_PUBLIC_KEY } from '#lib/release/manifest.js';
import type { ExtensionManifestSignature, LightFrameExtensionPackageManifest } from './contract.js';
import { FUTURE_DATE_TOLERANCE_MS } from './security-audit.js';

export const DEFAULT_EXTENSION_KEY_ID = 'lightframe-extensions-v1';

/** Dedicated Ed25519 public key (raw 32-byte base64) for official LightFrame extensions. */
export const EXTENSION_SIGNING_PUBLIC_KEY = 'Ne9DiezO5H8VIYEzAPm0G+u18xnkfTumUvPzdNgaSxQ=';

/** Default trusted Ed25519 public keys (raw 32-byte base64), keyed by `keyId` for key rotation. */
export const DEFAULT_TRUSTED_EXTENSION_KEYS: Readonly<Record<string, string>> = {
	[DEFAULT_EXTENSION_KEY_ID]: EXTENSION_SIGNING_PUBLIC_KEY,
	'lightframe-release-v1': RELEASE_PUBLIC_KEY
};

export type ExtensionSignatureVerification =
	| { status: 'unsigned' }
	| { status: 'valid'; keyId: string; signedAt: string }
	| {
			status: 'invalid';
			reason: 'unknown_key' | 'invalid_signature' | 'future_date' | 'date_mismatch';
			keyId?: string;
	  };

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
	const binary = atob(value);
	const bytes = new Uint8Array(new ArrayBuffer(binary.length));
	for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
	return bytes;
}

function toBase64(bytes: Uint8Array): string {
	let binary = '';
	for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
	return btoa(binary);
}

/**
 * Parses additional trusted public keys from an environment variable (JSON object `{ "keyId": "base64" }`
 * or comma-separated `keyId=base64` pairs) and merges them with the built-in LightFrame public key.
 */
export function buildTrustedExtensionKeys(rawExtraKeys?: string | null): Record<string, string> {
	const keys: Record<string, string> = { ...DEFAULT_TRUSTED_EXTENSION_KEYS };
	const trimmed = rawExtraKeys?.trim();
	if (!trimmed) return keys;

	if (trimmed.startsWith('{')) {
		try {
			const parsed: unknown = JSON.parse(trimmed);
			if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
				for (const [keyId, pub] of Object.entries(parsed as Record<string, unknown>)) {
					if (keyId.trim() && typeof pub === 'string' && pub.trim()) {
						keys[keyId.trim()] = pub.trim();
					}
				}
			}
		} catch {
			// Ignore malformed env config gracefully.
		}
		return keys;
	}

	for (const part of trimmed.split(',')) {
		const eq = part.indexOf('=');
		if (eq <= 0) continue;
		const keyId = part.slice(0, eq).trim();
		const pub = part.slice(eq + 1).trim();
		if (keyId && pub) keys[keyId] = pub;
	}
	return keys;
}

/**
 * Builds the deterministic canonical payload covered by an extension manifest's Ed25519 signature.
 * Covers every security-relevant field: identity, SemVer version, mode, permissions, public routes,
 * AI endpoints, minimum core version, and the UTC release timestamp.
 */
export function canonicalExtensionSigningPayload(
	manifest: Pick<
		LightFrameExtensionPackageManifest,
		| 'apiVersion'
		| 'id'
		| 'version'
		| 'mode'
		| 'author'
		| 'permissions'
		| 'publicRoutes'
		| 'publicPreviewPath'
		| 'aiToolsEndpoint'
		| 'minCoreVersion'
		| 'updatedAt'
		| 'screens'
		| 'sections'
	>,
	signedAt: string
): string {
	const screenRoutes = (manifest.screens ?? []).flatMap((screen) => [
		...(screen.publicRoutes ?? []),
		...(screen.publicPreviewPath ? [screen.publicPreviewPath] : [])
	]);
	const allRoutes = [...new Set([...(manifest.publicRoutes ?? []), ...(manifest.publicPreviewPath ? [manifest.publicPreviewPath] : []), ...screenRoutes])].sort();

	const allAiEndpoints = [
		...new Set([
			...(manifest.aiToolsEndpoint ? [manifest.aiToolsEndpoint] : []),
			...(manifest.sections ?? []).map((s) => s.aiToolsEndpoint).filter((v): v is string => Boolean(v)),
			...(manifest.screens ?? []).flatMap((screen) => [
				...(screen.aiToolsEndpoint ? [screen.aiToolsEndpoint] : []),
				...(screen.sections ?? []).map((s) => s.aiToolsEndpoint).filter((v): v is string => Boolean(v))
			])
		])
	].sort();

	return JSON.stringify({
		apiVersion: manifest.apiVersion,
		id: manifest.id,
		version: manifest.version,
		mode: manifest.mode,
		author: manifest.author,
		permissions: [...manifest.permissions].sort(),
		publicRoutes: allRoutes,
		aiToolsEndpoints: allAiEndpoints,
		minCoreVersion: manifest.minCoreVersion ?? null,
		updatedAt: manifest.updatedAt ?? null,
		signedAt
	});
}

/** Generates a new Ed25519 key pair (raw 32-byte public key + PKCS#8 private key, both base64). */
export async function generateExtensionKeyPair(): Promise<{
	publicKeyBase64: string;
	privateKeyPkcs8Base64: string;
}> {
	const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
	const rawPublic = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
	const pkcs8Private = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
	return {
		publicKeyBase64: toBase64(rawPublic),
		privateKeyPkcs8Base64: toBase64(pkcs8Private)
	};
}

/**
 * Signs an extension manifest with an Ed25519 PKCS#8 private key.
 * Automatically stamps `updatedAt` to `signedAt` (the real UTC signing timestamp) so release dates
 * come strictly from the signing pipeline and cannot be hand-edited afterward.
 */
export async function signExtensionManifest<T extends LightFrameExtensionPackageManifest>(
	manifest: T,
	privateKeyPkcs8Base64: string,
	keyId = DEFAULT_EXTENSION_KEY_ID,
	signedAt = new Date().toISOString()
): Promise<T & { updatedAt: string; signature: ExtensionManifestSignature }> {
	const privateKey = await crypto.subtle.importKey(
		'pkcs8',
		fromBase64(privateKeyPkcs8Base64),
		{ name: 'Ed25519' },
		false,
		['sign']
	);
	const stamped = { ...manifest, updatedAt: signedAt };
	const payload = canonicalExtensionSigningPayload(stamped, signedAt);
	const rawSignature = new Uint8Array(
		await crypto.subtle.sign({ name: 'Ed25519' }, privateKey, new TextEncoder().encode(payload))
	);
	return {
		...stamped,
		signature: {
			algorithm: 'Ed25519',
			keyId,
			signedAt,
			value: toBase64(rawSignature)
		}
	};
}

/**
 * Verifies the Ed25519 cryptographic signature attached to an extension manifest.
 * Detects unsigned manifests, unknown signing keys, tampered fields, future timestamps, and
 * mismatched `updatedAt` vs `signedAt`.
 */
export async function verifyExtensionManifestSignature(
	manifest: LightFrameExtensionPackageManifest,
	trustedKeys: Readonly<Record<string, string>> = DEFAULT_TRUSTED_EXTENSION_KEYS,
	nowMs = Date.now()
): Promise<ExtensionSignatureVerification> {
	const sig = manifest.signature;
	if (!sig) return { status: 'unsigned' };

	const signedMs = Date.parse(sig.signedAt);
	if (Number.isNaN(signedMs) || signedMs > nowMs + FUTURE_DATE_TOLERANCE_MS) {
		return { status: 'invalid', reason: 'future_date', keyId: sig.keyId };
	}

	if (!manifest.updatedAt || manifest.updatedAt !== sig.signedAt) {
		return { status: 'invalid', reason: 'date_mismatch', keyId: sig.keyId };
	}

	const publicKeyBase64 = trustedKeys[sig.keyId];
	if (!publicKeyBase64) {
		return { status: 'invalid', reason: 'unknown_key', keyId: sig.keyId };
	}

	try {
		const publicKey = await crypto.subtle.importKey(
			'raw',
			fromBase64(publicKeyBase64),
			{ name: 'Ed25519' },
			false,
			['verify']
		);
		const payload = canonicalExtensionSigningPayload(manifest, sig.signedAt);
		const verified = await crypto.subtle.verify(
			{ name: 'Ed25519' },
			publicKey,
			fromBase64(sig.value),
			new TextEncoder().encode(payload)
		);
		if (!verified) {
			return { status: 'invalid', reason: 'invalid_signature', keyId: sig.keyId };
		}
		return { status: 'valid', keyId: sig.keyId, signedAt: sig.signedAt };
	} catch {
		return { status: 'invalid', reason: 'invalid_signature', keyId: sig.keyId };
	}
}
