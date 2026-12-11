#!/usr/bin/env node
/**
 * LIGHTFRAME — Ed25519 manifest signing CLI for extensions.
 *
 * Commands:
 *   npm run ext:sign -- --generate-keypair
 *   EXTENSION_SIGNING_KEY=<pkcs8-base64> npm run ext:sign -- --manifest=extensions/crm/lightframe.extension.json --key-id=lightframe-extensions-v1
 *
 * The private key is ALWAYS read from `EXTENSION_SIGNING_KEY` (never passed as a CLI argument,
 * never committed to git). Signing automatically stamps `updatedAt` and `signature.signedAt` to
 * the real UTC timestamp from the signing environment.
 */
import { readFileSync, writeFileSync } from 'node:fs';

function fromBase64(value) {
	return new Uint8Array(Buffer.from(value, 'base64'));
}

function toBase64(bytes) {
	return Buffer.from(bytes).toString('base64');
}

function canonicalPayload(manifest, signedAt) {
	const screenRoutes = (manifest.screens ?? []).flatMap((screen) => [
		...(screen.publicRoutes ?? []),
		...(screen.publicPreviewPath ? [screen.publicPreviewPath] : [])
	]);
	const allRoutes = [
		...new Set([
			...(manifest.publicRoutes ?? []),
			...(manifest.publicPreviewPath ? [manifest.publicPreviewPath] : []),
			...screenRoutes
		])
	].sort();
	const allAiEndpoints = [
		...new Set([
			...(manifest.aiToolsEndpoint ? [manifest.aiToolsEndpoint] : []),
			...(manifest.sections ?? []).map((s) => s.aiToolsEndpoint).filter(Boolean),
			...(manifest.screens ?? []).flatMap((screen) => [
				...(screen.aiToolsEndpoint ? [screen.aiToolsEndpoint] : []),
				...(screen.sections ?? []).map((s) => s.aiToolsEndpoint).filter(Boolean)
			])
		])
	].sort();

	return JSON.stringify({
		apiVersion: manifest.apiVersion,
		id: manifest.id,
		version: manifest.version,
		mode: manifest.mode,
		author: manifest.author,
		permissions: [...(manifest.permissions ?? [])].sort(),
		publicRoutes: allRoutes,
		aiToolsEndpoints: allAiEndpoints,
		minCoreVersion: manifest.minCoreVersion ?? null,
		updatedAt: manifest.updatedAt ?? null,
		signedAt
	});
}

function parseFlags(argv) {
	const flags = {};
	for (const arg of argv) {
		if (!arg.startsWith('--')) continue;
		const eq = arg.indexOf('=');
		if (eq === -1) flags[arg.slice(2)] = 'true';
		else flags[arg.slice(2, eq)] = arg.slice(eq + 1);
	}
	return flags;
}

async function generateKeypair() {
	const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
	const rawPublic = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
	const pkcs8Private = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
	console.log('Public key (safe to publish / set in EXTENSION_TRUSTED_KEYS):');
	console.log(`  ${toBase64(rawPublic)}`);
	console.log('\nPrivate key (KEEP SECRET — store ONLY in 1Password / CI secret EXTENSION_SIGNING_KEY):');
	console.log(`  ${toBase64(pkcs8Private)}`);
}

async function signManifestFile(manifestPath, keyId) {
	const privateKeyBase64 = process.env.EXTENSION_SIGNING_KEY?.trim();
	if (!privateKeyBase64) {
		console.error('Missing EXTENSION_SIGNING_KEY environment variable (PKCS#8 Ed25519 private key in base64).');
		process.exit(1);
	}
	const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
	const signedAt = new Date().toISOString();
	manifest.updatedAt = signedAt;
	delete manifest.signature;

	const privateKey = await crypto.subtle.importKey(
		'pkcs8',
		fromBase64(privateKeyBase64),
		{ name: 'Ed25519' },
		false,
		['sign']
	);
	const payload = canonicalPayload(manifest, signedAt);
	const signatureBytes = new Uint8Array(
		await crypto.subtle.sign({ name: 'Ed25519' }, privateKey, new TextEncoder().encode(payload))
	);
	manifest.signature = {
		algorithm: 'Ed25519',
		keyId,
		signedAt,
		value: toBase64(signatureBytes)
	};
	writeFileSync(manifestPath, `${JSON.stringify(manifest, null, '\t')}\n`);
	console.log(`✓ Signed ${manifestPath} (v${manifest.version}, keyId=${keyId}, signedAt=${signedAt})`);
}

async function main() {
	const flags = parseFlags(process.argv.slice(2));
	if (flags['generate-keypair']) {
		await generateKeypair();
		return;
	}
	if (!flags.manifest) {
		console.error('Usage:\n  npm run ext:sign -- --generate-keypair\n  EXTENSION_SIGNING_KEY=... npm run ext:sign -- --manifest=<path> [--key-id=lightframe-extensions-v1]');
		process.exit(1);
	}
	await signManifestFile(flags.manifest, flags['key-id'] ?? 'lightframe-extensions-v1');
}

main().catch((err) => {
	console.error(err instanceof Error ? err.message : String(err));
	process.exit(1);
});
