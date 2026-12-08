import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { archiveUrl, sha256Hex } from '#lib/release/manifest.js';
import { createRelay, sanitizePublicOrigin, validateUpdatePayload } from '../../relay/src/server.mjs';

/** Crée une archive ZIP minimale non compressée (méthode STORED) en mémoire pour les tests. */
function makeStoredZip(files: Record<string, string>): ArrayBuffer {
	const encoder = new TextEncoder();
	const localChunks: Uint8Array[] = [];
	const centralChunks: Uint8Array[] = [];
	let offset = 0;

	for (const [name, content] of Object.entries(files)) {
		const nameBytes = encoder.encode(name);
		const dataBytes = encoder.encode(content);
		const local = new Uint8Array(30 + nameBytes.length + dataBytes.length);
		const lv = new DataView(local.buffer);
		lv.setUint32(0, 0x04034b50, true);
		lv.setUint16(4, 20, true);
		lv.setUint16(8, 0, true);
		lv.setUint32(18, dataBytes.length, true);
		lv.setUint32(22, dataBytes.length, true);
		lv.setUint16(26, nameBytes.length, true);
		local.set(nameBytes, 30);
		local.set(dataBytes, 30 + nameBytes.length);
		localChunks.push(local);

		const central = new Uint8Array(46 + nameBytes.length);
		const cv = new DataView(central.buffer);
		cv.setUint32(0, 0x02014b50, true);
		cv.setUint16(4, 20, true);
		cv.setUint16(6, 20, true);
		cv.setUint16(10, 0, true);
		cv.setUint32(20, dataBytes.length, true);
		cv.setUint32(24, dataBytes.length, true);
		cv.setUint16(28, nameBytes.length, true);
		cv.setUint32(42, offset, true);
		central.set(nameBytes, 46);
		centralChunks.push(central);

		offset += local.length;
	}

	const centralSize = centralChunks.reduce((sum, c) => sum + c.length, 0);
	const eocd = new Uint8Array(22);
	const ev = new DataView(eocd.buffer);
	ev.setUint32(0, 0x06054b50, true);
	ev.setUint16(8, Object.keys(files).length, true);
	ev.setUint16(10, Object.keys(files).length, true);
	ev.setUint32(12, centralSize, true);
	ev.setUint32(16, offset, true);

	const total = offset + centralSize + eocd.length;
	const out = new Uint8Array(total);
	let pos = 0;
	for (const chunk of [...localChunks, ...centralChunks, eocd]) {
		out.set(chunk, pos);
		pos += chunk.length;
	}
	return out.buffer;
}

const tempDirs: string[] = [];
afterEach(() => {
	while (tempDirs.length) {
		const dir = tempDirs.pop();
		if (dir) rmSync(dir, { recursive: true, force: true });
	}
});

describe('relay validation & anti-SSRF', () => {
	it('bloque localhost, HTTP non chiffré et IP privées dans origin', () => {
		expect(sanitizePublicOrigin('https://mysite.example.com/admin')).toBe('https://mysite.example.com');
		expect(sanitizePublicOrigin('http://mysite.example.com')).toBeNull();
		expect(sanitizePublicOrigin('https://localhost:8787')).toBeNull();
		expect(sanitizePublicOrigin('https://127.0.0.1')).toBeNull();
		expect(sanitizePublicOrigin('https://192.168.1.10')).toBeNull();
		expect(sanitizePublicOrigin('https://169.254.169.254')).toBeNull();
		expect(sanitizePublicOrigin('https://10.0.0.1')).toBeNull();
	});

	it('valide les champs requis du payload /update', () => {
		expect(validateUpdatePayload({}).error).toBeTruthy();
		const ok = validateUpdatePayload({
			accountId: '0123456789abcdef0123456789abcdef',
			workerName: 'demo-site',
			token: 'cf-token-xyz',
			installed: '1.8.0',
			appliedMigrations: ['0001_init.sql', '../evil.sql'],
			origin: 'https://demo.example.com/admin'
		});
		expect(ok.error).toBeUndefined();
		expect(ok.payload?.appliedMigrations).toEqual(['0001_init.sql']);
		expect(ok.payload?.origin).toBe('https://demo.example.com');
	});
});

describe('relay end-to-end job lifecycle', () => {
	it('vérifie la signature Ed25519, met en cache le ZIP, déploie et protège /jobs/:id', async () => {
		const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
		const publicKeyBytes = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
		const publicKeyBase64 = Buffer.from(publicKeyBytes).toString('base64');

		const zipBuffer = makeStoredZip({
			'release.json': JSON.stringify({
				product: 'lightframe',
				version: '1.9.0',
				worker: { main: '_worker.js', compatibilityDate: '2026-01-01', compatibilityFlags: ['nodejs_compat'] },
				durableObjectTags: ['v1-page-rooms'],
				migrations: ['0001_init.sql'],
				assetsConfig: {},
				assets: [{ path: '/app.js', size: 11, hash: 'abc123', type: 'application/javascript' }]
			}),
			'_worker.js': 'export default { fetch() { return new Response("ok"); } }',
			'migrations/0001_init.sql': 'SELECT 1;',
			'assets/app.js': 'console.log'
		});

		const archiveHash = await sha256Hex(zipBuffer);
		const payload = JSON.stringify({
			version: '1.9.0',
			publishedAt: '2026-12-08T10:00:00.000Z',
			notes: 'Release 1.9.0',
			highlights: null,
			archive: {
				name: 'lightframe-v1.9.0.zip',
				url: archiveUrl('1.9.0'),
				sha256: archiveHash,
				size: zipBuffer.byteLength
			}
		});
		const signature = Buffer.from(
			await crypto.subtle.sign({ name: 'Ed25519' }, pair.privateKey, new TextEncoder().encode(payload))
		).toString('base64');
		const signedManifest = JSON.stringify({ payload, signature });

		let deployedVersionId = '';
		const fetcher = async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = String(input);
			if (url === 'https://releases.test/latest.json') return new Response(signedManifest, { status: 200 });
			if (url === archiveUrl('1.9.0')) return new Response(zipBuffer, { status: 200 });
			if (url.endsWith('/settings')) {
				return Response.json({ success: true, result: { bindings: [{ name: 'AUTH_DB', type: 'd1', id: 'db-1' }] } });
			}
			if (url.endsWith('/deployments') && (!init?.method || init.method === 'GET')) {
				return Response.json({ success: true, result: { deployments: [{ versions: [{ version_id: 'v-prev', percentage: 100 }] }] } });
			}
			if (url.endsWith('/assets-upload-session')) {
				return Response.json({ success: true, result: { jwt: 'assets-jwt', buckets: [] } });
			}
			if (url.endsWith('/versions')) {
				return Response.json({ success: true, result: { id: 'v-new' } });
			}
			if (url.endsWith('/deployments') && init?.method === 'POST') {
				const body = JSON.parse(String(init.body)) as { versions: Array<{ version_id: string }> };
				deployedVersionId = body.versions[0].version_id;
				return Response.json({ success: true, result: {} });
			}
			if (url === 'https://demo.example.com/api/lightframe/status') {
				return Response.json({ version: '1.9.0' });
			}
			return new Response('unexpected: ' + url, { status: 500 });
		};

		const cacheDir = mkdtempSync(join(tmpdir(), 'lf-relay-'));
		tempDirs.push(cacheDir);
		const relay = createRelay({
			cacheDir,
			fetcher: fetcher as unknown as typeof fetch,
			sleep: async () => undefined,
			manifestUrl: 'https://releases.test/latest.json',
			publicKey: publicKeyBase64,
			healthAttempts: 2,
			healthWaitMs: 0
		});

		const enqueueRes = await relay.handleRequest({
			method: 'POST',
			pathname: '/update',
			headers: {},
			ip: '203.0.113.10',
			bodyText: JSON.stringify({
				accountId: '0123456789abcdef0123456789abcdef',
				workerName: 'demo-site',
				token: 'cf-secret-token',
				installed: '1.8.1',
				appliedMigrations: ['0001_init.sql'],
				origin: 'https://demo.example.com'
			})
		});
		expect(enqueueRes.status).toBe(202);
		const { jobId, jobToken } = enqueueRes.body as { jobId: string; jobToken: string };

		// Attend la fin du job asynchrone.
		for (let i = 0; i < 20; i += 1) {
			const check = await relay.handleRequest({
				method: 'GET',
				pathname: `/jobs/${jobId}`,
				headers: { authorization: `Bearer ${jobToken}` },
				ip: '203.0.113.10'
			});
			if ((check.body as { status: string }).status === 'completed') {
				expect((check.body as { conclusion: string }).conclusion).toBe('success');
				break;
			}
			await new Promise((r) => setTimeout(r, 10));
		}
		expect(deployedVersionId).toBe('v-new');

		// Mauvais jeton de tâche : 404.
		const forbidden = await relay.handleRequest({
			method: 'GET',
			pathname: `/jobs/${jobId}`,
			headers: { authorization: 'Bearer wrong-token' },
			ip: '203.0.113.10'
		});
		expect(forbidden.status).toBe(404);
	});
});
