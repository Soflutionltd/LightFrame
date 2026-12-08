import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { memoryD1 } from '../../../test/memory-d1';
import { protectFiles, takeCheckpoint } from './checkpoint';
import { fullPool, snapshotKey, type BackupFile, type BackupManifest } from './format';
import { advanceRun, listSnapshots, startRestore, type BackupContext, type Budget, type MediaBucket } from './runs';
import { runScheduledBackups } from './schedule';
import type { BackupStore } from './store';

const text = (value: string) => new Response(value).body as ReadableStream;
const read = (body: ReadableStream) => new Response(body).text();
const wide = (): Budget => ({ deadline: Date.now() + 60_000, files: 1_000 });
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

function memoryMedia(): MediaBucket & { files: Map<string, { content: string; file: BackupFile }>; add(key: string, content: string): void } {
	const files = new Map<string, { content: string; file: BackupFile }>();
	const describeFile = (key: string, content: string): BackupFile => ({
		key,
		size: content.length,
		etag: [...content].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 7).toString(16).padStart(32, '0'),
		contentType: 'image/png',
		originalName: `${key.split('/').pop()}`
	});
	return {
		files,
		add: (key, content) => void files.set(key, { content, file: describeFile(key, content) }),
		list: async (prefix) => [...files.values()].map((entry) => entry.file).filter((file) => file.key.startsWith(prefix)),
		get: async (key) => {
			const entry = files.get(key);
			return entry ? { body: text(entry.content), size: entry.content.length } : null;
		},
		etag: async (key) => files.get(key)?.file.etag ?? null,
		put: async (key, body, file) => {
			const content = await read(body);
			files.set(key, { content, file: { ...describeFile(key, content), contentType: file.contentType, originalName: file.originalName } });
		},
		delete: async (keys) => keys.forEach((key) => files.delete(key))
	};
}

function memoryStore(): BackupStore & { objects: Map<string, string> } {
	const objects = new Map<string, string>();
	return {
		target: 'r2',
		objects,
		async put(key, body) {
			objects.set(key, typeof body === 'string' ? body : await read(body));
		},
		get: async (key) => {
			const value = objects.get(key);
			return value === undefined ? null : { body: text(value), size: value.length, contentType: 'application/octet-stream' };
		},
		list: async (prefix) => [...objects.keys()].filter((key) => key.startsWith(prefix)).map((key) => ({ key, size: objects.get(key)?.length ?? 0 })),
		delete: async (keys) => keys.forEach((key) => objects.delete(key))
	};
}

function setup() {
	const db = memoryD1(readdirSync('migrations').filter((file) => file.endsWith('.sql')).sort());
	const run = (sql: string, ...values: (string | number | null)[]) => db.raw.prepare(sql).run(...values);
	run(`INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('u1', 'Ana', 'ana@example.com', 1, 0, 0)`);
	// Lignes datées avant l'horloge du test : la date réelle du jour ne doit pas les rendre « récentes ».
	run(`INSERT INTO sites (id, user_id, name, slug, created_at, updated_at) VALUES ('site-aaa1', 'u1', 'Galerie Exemple', 'galerie-exemple', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`);
	run(`INSERT INTO site_members (id, site_id, user_id, role) VALUES ('m1', 'site-aaa1', 'u1', 'owner')`);
	run(`INSERT INTO pages (id, site_id, title, slug, created_at, updated_at) VALUES ('pg1', 'site-aaa1', 'Accueil', 'accueil', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`);
	const media = memoryMedia();
	media.add('site-aaa1/a.png', 'image-a');
	media.add('site-aaa1/b.png', 'image-b');
	const store = memoryStore();
	const clock = { at: Date.parse('2026-12-04T10:00:00Z') };
	const ctx: BackupContext = {
		dbs: { content: db, auth: db },
		media,
		store: async () => store,
		now: () => new Date((clock.at += 1000))
	};
	const count = (sql: string) => (db.raw.prepare(sql).get() as { n: number }).n;
	return { db, run, media, store, ctx, clock, count };
}

const manifestOf = (store: BackupStore & { objects: Map<string, string> }, snapshotId: string) =>
	JSON.parse(store.objects.get(snapshotKey(snapshotId, 'manifest.json')) ?? 'null') as BackupManifest | null;

describe('points de restauration', () => {
	it('sont activés sans réglage, copient le site et notent leur motif', async () => {
		const { ctx, store } = setup();
		const point = await takeCheckpoint(ctx, 'site-aaa1', 'update', 'u1', wide());
		expect(point).toMatchObject({ state: 'done', source: 'pre-restore', reason: 'update', target: 'r2' });
		const manifest = manifestOf(store, point?.snapshotId ?? '');
		expect(manifest).toMatchObject({ source: 'pre-restore', reason: 'update', files: 2, mode: 'full' });
	});

	it('ne recopient que les fichiers nouveaux depuis le point complet précédent', async () => {
		const { ctx, store, media, clock } = setup();
		const first = await takeCheckpoint(ctx, 'site-aaa1', 'update', 'u1', wide());
		media.add('site-aaa1/c.png', 'image-c');
		clock.at += 11 * MINUTE;
		const second = await takeCheckpoint(ctx, 'site-aaa1', 'import', 'u1', wide());
		expect(second).toMatchObject({ mode: 'incremental', baseSnapshotId: first?.snapshotId });
		const pool = fullPool(first?.snapshotId ?? '');
		expect([...store.objects.keys()].filter((key) => key.startsWith(pool))).toHaveLength(3);
	});

	it('réutilisent le point récent du même motif, en prennent un nouveau passé le délai', async () => {
		const { ctx, clock, count } = setup();
		const first = await takeCheckpoint(ctx, 'site-aaa1', 'delete', 'u1', wide());
		clock.at += 5 * MINUTE;
		expect((await takeCheckpoint(ctx, 'site-aaa1', 'delete', 'u1', wide()))?.id).toBe(first?.id);
		expect((await takeCheckpoint(ctx, 'site-aaa1', 'styles', 'u1', wide()))?.id).not.toBe(first?.id);
		clock.at += 6 * MINUTE;
		expect((await takeCheckpoint(ctx, 'site-aaa1', 'delete', 'u1', wide()))?.id).not.toBe(first?.id);
		expect(count("SELECT COUNT(*) AS n FROM backup_runs WHERE source = 'pre-restore'")).toBe(3);
	});

	it('en prennent un nouveau quand le site a changé depuis le point récent', async () => {
		const { ctx, clock, run, count } = setup();
		const first = await takeCheckpoint(ctx, 'site-aaa1', 'delete', 'u1', wide());
		clock.at += 2 * MINUTE;
		// Une suppression ne date rien : le point reste valable.
		run(`DELETE FROM pages WHERE id = 'pg1'`);
		expect((await takeCheckpoint(ctx, 'site-aaa1', 'delete', 'u1', wide()))?.id).toBe(first?.id);
		clock.at += 2 * MINUTE;
		run(`INSERT INTO pages (id, site_id, title, slug, created_at, updated_at) VALUES ('pg2', 'site-aaa1', 'Contact', 'contact', ?1, ?1)`, new Date(clock.at).toISOString());
		clock.at += MINUTE;
		const second = await takeCheckpoint(ctx, 'site-aaa1', 'delete', 'u1', wide());
		expect(second?.id).not.toBe(first?.id);
		clock.at += MINUTE;
		// Format écrit par SQLite (`AAAA-MM-JJ HH:MM:SS`) : comparé lui aussi.
		run(`UPDATE pages SET updated_at = ?1 WHERE id = 'pg2'`, new Date(clock.at).toISOString().replace('T', ' ').slice(0, 19));
		clock.at += MINUTE;
		expect((await takeCheckpoint(ctx, 'site-aaa1', 'delete', 'u1', wide()))?.id).not.toBe(second?.id);
		expect(count("SELECT COUNT(*) AS n FROM backup_runs WHERE source = 'pre-restore'")).toBe(3);
	});

	it('ne sont pas pris quand le site les a coupés', async () => {
		const { ctx, run, count } = setup();
		run(`INSERT INTO backup_settings (site_id, checkpoints_enabled) VALUES ('site-aaa1', 0)`);
		expect(await takeCheckpoint(ctx, 'site-aaa1', 'update', 'u1', wide())).toBeNull();
		expect(count('SELECT COUNT(*) AS n FROM backup_runs')).toBe(0);
	});

	it('gardent un fichier supprimé avant que la copie des fichiers l’ait atteint, et le rendent à la restauration', async () => {
		const { ctx, media } = setup();
		// Un seul fichier copié pendant l'action : b.png attend encore son tour.
		const point = await protectFiles(ctx, 'site-aaa1', ['site-aaa1/b.png'], 'u1', { deadline: Date.now() + 60_000, files: 1 });
		expect(point?.state).toBe('running');
		await media.delete(['site-aaa1/b.png']);
		const done = await advanceRun(ctx, point?.id ?? '', wide());
		expect(done?.state, done?.error ?? '').toBe('done');
		const restore = await startRestore(ctx, { siteId: 'site-aaa1', target: 'r2', snapshotId: point?.snapshotId ?? '', userId: 'u1' });
		expect((await advanceRun(ctx, restore.id, wide()))?.state).toBe('done');
		expect(media.files.get('site-aaa1/b.png')?.content).toBe('image-b');
	});

	it('avancent avec la tâche horaire, sauf celui d’une restauration', async () => {
		const { ctx } = setup();
		const point = await takeCheckpoint(ctx, 'site-aaa1', 'ai', 'u1', { deadline: Date.now() + 60_000, files: 1 });
		expect(point?.state).toBe('running');
		expect(await runScheduledBackups(ctx, wide())).toMatchObject({ advanced: 1, started: 0 });
	});

	it('sont gardés 30 jours, 10 au plus, et toujours les 2 derniers', async () => {
		const { ctx, store, clock } = setup();
		for (let index = 0; index < 12; index += 1) {
			clock.at += 11 * MINUTE;
			await takeCheckpoint(ctx, 'site-aaa1', 'delete', 'u1', wide());
		}
		const points = async () => (await listSnapshots(store)).filter((manifest) => manifest.source === 'pre-restore');
		expect(await points()).toHaveLength(10);
		clock.at += 40 * DAY;
		await takeCheckpoint(ctx, 'site-aaa1', 'delete', 'u1', wide());
		expect(await points()).toHaveLength(2);
	});

	it('gardent le dernier point de chaque motif, même après une longue série d’un autre', async () => {
		const { ctx, store, clock } = setup();
		const update = await takeCheckpoint(ctx, 'site-aaa1', 'update', 'u1', wide());
		for (let index = 0; index < 14; index += 1) {
			clock.at += 31 * MINUTE;
			await takeCheckpoint(ctx, 'site-aaa1', 'ai', 'u1', wide());
		}
		const points = (await listSnapshots(store)).filter((manifest) => manifest.source === 'pre-restore');
		expect(points).toHaveLength(10);
		expect(points.map((manifest) => manifest.snapshotId)).toContain(update?.snapshotId);
	});
});
