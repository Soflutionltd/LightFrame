import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { archiveName, archiveUrl, sha256Hex, type ReleaseManifest } from '#lib/release/manifest.js';
import { selfHostedUpdatePolicy } from '#lib/utils/semver.js';
import { durableObjectTags } from '#lib/release/notes.js';
import { DURABLE_OBJECT_TAGS, installLatest, SelfUpdateError, type SelfUpdateDeps } from './engine.js';
import { ZipArchive } from './zip.js';

const TARGET = { accountId: 'acct', workerName: 'my-site', token: 'test-token' };
const API = 'https://api.cloudflare.com/client/v4/accounts/acct';
const ORIGIN = 'https://my-site.example';

let dir: string;
let archive: ArrayBuffer;
let manifest: ReleaseManifest;

function buildArchive(tags: string[]): ArrayBuffer {
	const stage = mkdtempSync(join(dir, 'stage-'));
	const files: Record<string, string> = {
		'worker/_worker.js': 'export default {};',
		'assets/_app/version.json': '{"version":"2"}',
		'migrations/0000_init.sql': 'CREATE TABLE a (id TEXT);',
		'migrations/0001_more.sql': "CREATE TABLE b (\n  id TEXT\n);\nINSERT INTO b VALUES ('x');",
		'release.json': JSON.stringify({
			product: 'lightframe',
			version: '1.6.0',
			worker: { main: 'worker/_worker.js', compatibilityDate: '2025-01-01', compatibilityFlags: ['nodejs_compat'] },
			durableObjectTags: tags,
			migrations: ['0000_init.sql', '0001_more.sql'],
			assetsConfig: { _headers: '/_app/*\n  Cache-Control: no-cache\n' },
			assets: [{ path: '/_app/version.json', size: 15, hash: 'a'.repeat(32), type: 'application/json' }]
		})
	};
	for (const [name, content] of Object.entries(files)) {
		mkdirSync(join(stage, name, '..'), { recursive: true });
		writeFileSync(join(stage, name), content);
	}
	const file = join(dir, `${tags.join('-') || 'none'}.zip`);
	const result = spawnSync('zip', ['-X', '-r', '-9', '-q', file, '.'], { cwd: stage });
	if (result.status !== 0) throw new Error(`zip a échoué : ${String(result.stderr)}`);
	const bytes = readFileSync(file);
	return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

async function manifestFor(buffer: ArrayBuffer): Promise<ReleaseManifest> {
	return {
		version: '1.6.0',
		publishedAt: '2026-12-01T10:00:00.000Z',
		notes: '',
		highlights: null,
		archive: { name: archiveName('1.6.0'), url: archiveUrl('1.6.0'), sha256: await sha256Hex(buffer), size: buffer.byteLength }
	};
}

interface Call {
	method: string;
	url: string;
	body: unknown;
}

/** Faux réseau : l'archive, l'API de Cloudflare et l'adresse publique de l'instance. */
function network(options: { archive?: ArrayBuffer; status?: () => Response } = {}) {
	const calls: Call[] = [];
	const ok = (result: unknown, status = 200) => Response.json({ success: true, result }, { status });
	const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = String(input);
		const method = init?.method ?? 'GET';
		calls.push({ method, url, body: init?.body ?? null });
		if (url === archiveUrl('1.6.0')) return new Response(options.archive ?? archive);
		if (url === `${ORIGIN}/api/lightframe/status`) return options.status ? options.status() : Response.json({ version: '1.6.0' });
		if (url === `${API}/workers/scripts/my-site/settings`) {
			return ok({
				bindings: [
					{ name: 'AUTH_DB', type: 'd1', id: 'db-id' },
					{ name: 'BETTER_AUTH_SECRET', type: 'secret_text' },
					{ name: 'ASSETS', type: 'assets' }
				]
			});
		}
		if (url === `${API}/d1/database/db-id/query`) return ok([]);
		if (url === `${API}/workers/scripts/my-site/deployments` && method === 'GET') {
			return ok({ deployments: [{ versions: [{ version_id: 'previous-version', percentage: 100 }] }] });
		}
		if (url === `${API}/workers/scripts/my-site/assets-upload-session`) return ok({ jwt: 'session-jwt', buckets: [['a'.repeat(32)]] });
		if (url === `${API}/workers/assets/upload?base64=true`) return ok({ jwt: 'completion-jwt' }, 201);
		if (url === `${API}/workers/scripts/my-site/versions`) return ok({ id: 'new-version' });
		if (url === `${API}/workers/scripts/my-site/deployments`) return ok({});
		return new Response('inattendu', { status: 599 });
	}) as typeof fetch;
	return { calls, fetcher };
}

function deps(fetcher: typeof fetch, overrides: Partial<SelfUpdateDeps> = {}): SelfUpdateDeps {
	return {
		target: TARGET,
		installed: '1.5.0',
		appliedMigrations: async () => ['0000_init.sql'],
		origin: ORIGIN,
		fetcher,
		sleep: async () => {},
		...overrides
	};
}

const deployments = (calls: Call[]) =>
	calls.filter((call) => call.method === 'POST' && call.url.endsWith('/deployments')).map((call) => JSON.parse(String(call.body)).versions[0].version_id);

beforeAll(async () => {
	dir = mkdtempSync(join(tmpdir(), 'lf-self-update-'));
	archive = buildArchive(DURABLE_OBJECT_TAGS);
	manifest = await manifestFor(archive);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('archive ZIP', () => {
	it('lit les fichiers compressés produits par la fabrication', async () => {
		const zip = new ZipArchive(archive);
		expect(zip.names().sort()).toContain('migrations/0001_more.sql');
		expect(await zip.text('worker/_worker.js')).toBe('export default {};');
		await expect(zip.read('absent.txt')).rejects.toThrow(/absent/);
	});

	it('refuse un fichier qui n’est pas une archive', () => {
		expect(() => new ZipArchive(new TextEncoder().encode('pas une archive, juste du texte').buffer as ArrayBuffer)).toThrow(/illisible/);
	});
});

describe('installation de la dernière version', () => {
	it('applique les migrations manquantes, envoie la version et la met en ligne', async () => {
		const { calls, fetcher } = network();
		expect(await installLatest(deps(fetcher), manifest)).toBe('confirmed');

		const queries = calls.filter((call) => call.url.endsWith('/query')).map((call) => JSON.parse(String(call.body)).sql as string);
		expect(queries).toHaveLength(1);
		expect(queries[0]).toContain('CREATE TABLE b');
		expect(queries[0]).toContain("INSERT INTO d1_migrations (name) VALUES ('0001_more.sql');");

		const version = calls.find((call) => call.url.endsWith('/versions'))?.body as FormData;
		const metadata = JSON.parse(String(version.get('metadata')));
		expect(version.get('bindings_inherit')).toBe('strict');
		expect(metadata.bindings).toEqual([
			{ type: 'inherit', name: 'AUTH_DB' },
			{ type: 'inherit', name: 'BETTER_AUTH_SECRET' },
			{ type: 'assets', name: 'ASSETS' }
		]);
		expect(metadata.assets).toEqual({ jwt: 'completion-jwt', config: { _headers: '/_app/*\n  Cache-Control: no-cache\n' } });
		expect(await (version.get('_worker.js') as File).text()).toBe('export default {};');
		expect(deployments(calls)).toEqual(['new-version']);
	});

	it('n’envoie rien si le fichier ne correspond pas à l’empreinte publiée', async () => {
		const { calls, fetcher } = network();
		const tampered = { ...manifest, archive: { ...manifest.archive, sha256: 'b'.repeat(64) } };
		await expect(installLatest(deps(fetcher), tampered)).rejects.toMatchObject({ code: 'checksum' });
		expect(calls.filter((call) => call.url.startsWith(API))).toHaveLength(0);
	});

	it('refuse une version déjà installée', async () => {
		await expect(installLatest(deps(network().fetcher, { installed: '1.6.0' }), manifest)).rejects.toMatchObject({ code: 'up_to_date' });
	});

	it('demande une réinstallation quand la version ajoute un Durable Object', async () => {
		const other = buildArchive([...DURABLE_OBJECT_TAGS, 'v2-new-object']);
		const { calls, fetcher } = network({ archive: other });
		await expect(installLatest(deps(fetcher), await manifestFor(other))).rejects.toMatchObject({ code: 'reinstall' });
		expect(calls.filter((call) => call.url.startsWith(API))).toHaveLength(0);
	});

	it('revient à la version précédente si la nouvelle répond en erreur', async () => {
		const { calls, fetcher } = network({ status: () => new Response('erreur', { status: 500 }) });
		await expect(installLatest(deps(fetcher), manifest)).rejects.toBeInstanceOf(SelfUpdateError);
		expect(deployments(calls)).toEqual(['new-version', 'previous-version']);
	});

	it('laisse la version en place si l’instance ne se joint pas elle-même', async () => {
		const { calls, fetcher } = network({ status: () => new Response('error code: 1042', { status: 404 }) });
		expect(await installLatest(deps(fetcher), manifest)).toBe('deployed');
		expect(deployments(calls)).toEqual(['new-version']);
	});

	it('rapporte un refus de Cloudflare', async () => {
		const { fetcher } = network();
		const refusing = (async (input: RequestInfo | URL, init?: RequestInit) =>
			String(input).endsWith('/versions')
				? Response.json({ success: false, errors: [{ code: 10057, message: 'binding not found' }] }, { status: 400 })
				: fetcher(input, init)) as typeof fetch;
		await expect(installLatest(deps(refusing), manifest)).rejects.toMatchObject({ code: 'cloudflare', detail: '10057 binding not found' });
	});
});

describe('règles', () => {
	it('déclare les mêmes Durable Objects que la configuration distribuée', () => {
		const config = readFileSync(new URL('../../../../wrangler.toml', import.meta.url), 'utf8');
		expect(DURABLE_OBJECT_TAGS).toEqual(durableObjectTags(config));
	});

	it('hors flotte, la case décide seule ; une majeure attend toujours un clic', () => {
		expect(selfHostedUpdatePolicy('1.5.0', '1.5.1', false)).toBe('manual');
		expect(selfHostedUpdatePolicy('1.5.0', '1.5.1', true)).toBe('automatic');
		expect(selfHostedUpdatePolicy('1.5.0', '1.6.0', true)).toBe('automatic');
		expect(selfHostedUpdatePolicy('1.5.0', '2.0.0', true)).toBe('manual');
		expect(selfHostedUpdatePolicy('1.5.0', '1.5.0', true)).toBe('none');
	});
});
