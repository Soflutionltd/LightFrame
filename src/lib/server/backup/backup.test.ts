import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { memoryD1 } from '../../../test/memory-d1';
import { fullPool, poolKey, snapshotKey, type BackupFile, type BackupManifest, type BackupMode } from './format';
import {
	advanceRun,
	cancelSiteRuns,
	finishUpload,
	listRuns,
	listSnapshots,
	pruneStore,
	startBackup,
	startRestore,
	uploadKey,
	BackupBusyError,
	type BackupContext,
	type Budget,
	type MediaBucket
} from './runs';
import { effectiveFullFrequency, isDue, runScheduledBackups } from './schedule';
import { decryptSecret, encryptSecret } from './secret';
import { BackupSettingsError, getBackupSettings, getS3Config, saveBackupSettings } from './settings';
import { normalizeEndpoint, normalizePrefix, s3Store, type BackupStore } from './store';

const SECRET = 'un-secret-d-instance-assez-long-pour-les-tests';
const text = (value: string) => new Response(value).body as ReadableStream;
const read = (body: ReadableStream) => new Response(body).text();
const wide = (): Budget => ({ deadline: Date.now() + 60_000, files: 1_000 });

function memoryMedia(): MediaBucket & { files: Map<string, { content: string; file: BackupFile }>; add(key: string, content: string): void } {
	const files = new Map<string, { content: string; file: BackupFile }>();
	const describeFile = (key: string, content: string): BackupFile => ({
		key,
		size: content.length,
		// Empreinte de 32 caractères hexadécimaux, comme celle de R2, dérivée du contenu.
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

function memoryStore(target: 'r2' | 's3' = 'r2'): BackupStore & { objects: Map<string, string>; puts: string[]; fail?: Error } {
	const objects = new Map<string, string>();
	const puts: string[] = [];
	const store: BackupStore & { objects: Map<string, string>; puts: string[]; fail?: Error } = {
		target,
		objects,
		puts,
		async put(key, body) {
			if (store.fail && (key.startsWith('files/') || key.startsWith('pools/'))) throw store.fail;
			objects.set(key, typeof body === 'string' ? body : await read(body));
			puts.push(key);
		},
		get: async (key) => {
			const value = objects.get(key);
			return value === undefined ? null : { body: text(value), size: value.length, contentType: 'application/octet-stream' };
		},
		list: async (prefix) => [...objects.keys()].filter((key) => key.startsWith(prefix)).map((key) => ({ key, size: objects.get(key)?.length ?? 0 })),
		delete: async (keys) => keys.forEach((key) => objects.delete(key))
	};
	return store;
}

function setup() {
	const db = memoryD1(readdirSync('migrations').filter((file) => file.endsWith('.sql')).sort());
	const run = (sql: string, ...values: (string | number | null)[]) => db.raw.prepare(sql).run(...values);
	run(`INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('u1', 'Ana', 'ana@example.com', 1, 0, 0)`);
	run(`INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('u2', 'Noah', 'noah@example.com', 1, 0, 0)`);
	run(`INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('u9', 'Ailleurs', 'ailleurs@example.com', 1, 0, 0)`);
	run(`INSERT INTO account (id, accountId, providerId, userId, password, createdAt, updatedAt) VALUES ('a1', 'u1', 'credential', 'u1', 'hache-ana', 0, 0)`);
	run(`INSERT INTO session (id, expiresAt, token, createdAt, updatedAt, userId) VALUES ('se1', 0, 'jeton-de-session', 0, 0, 'u1')`);
	run(`INSERT INTO sites (id, user_id, name, slug) VALUES ('site-aaa1', 'u1', 'Galerie Exemple', 'galerie-exemple')`);
	run(`INSERT INTO sites (id, user_id, name, slug) VALUES ('site-bbb2', 'u9', 'Autre', 'autre')`);
	run(`INSERT INTO site_members (id, site_id, user_id, role) VALUES ('m1', 'site-aaa1', 'u1', 'owner')`);
	run(`INSERT INTO site_members (id, site_id, user_id, role) VALUES ('m2', 'site-aaa1', 'u2', 'editor')`);
	run(`INSERT INTO site_members (id, site_id, user_id, role) VALUES ('m9', 'site-bbb2', 'u9', 'owner')`);
	run(`INSERT INTO pages (id, site_id, title, slug, content) VALUES ('pg1', 'site-aaa1', 'Accueil', 'accueil', '{"blocks":[{"props":{"src":"/r2/site-aaa1/a.png"}}]}')`);
	run(`INSERT INTO pages (id, site_id, title, slug) VALUES ('pg9', 'site-bbb2', 'Autre', 'autre')`);
	run(`INSERT INTO page_versions (id, page_id, content, version_name) VALUES ('v1', 'pg1', '{}', 'publish-1')`);
	run(`INSERT INTO posts (id, site_id, title, slug) VALUES ('p1', 'site-aaa1', 'Vernissage', 'vernissage')`);
	run(`INSERT INTO inquiries (id, site_id, name, email, message) VALUES ('q1', 'site-aaa1', 'Visiteur', 'visiteur@example.com', 'Bonjour')`);
	run(`INSERT INTO media (id, site_id, filename, original_name, url, type, size) VALUES ('md1', 'site-aaa1', 'site-aaa1/a.png', 'a.png', '/r2/site-aaa1/a.png', 'image', 5)`);

	const media = memoryMedia();
	media.add('site-aaa1/a.png', 'image-a');
	media.add('site-aaa1/b.png', 'image-b');
	media.add('site-bbb2/z.png', 'image-z');
	const stores = { r2: memoryStore('r2'), s3: memoryStore('s3') };
	let clock = Date.parse('2026-11-18T10:00:00Z');
	const ctx: BackupContext = {
		dbs: { content: db, auth: db },
		media,
		store: async (_siteId, target) => stores[target],
		// Chaque lecture de l'heure avance d'une seconde : deux sauvegardes n'ont jamais le même identifiant.
		now: () => new Date((clock += 1000))
	};
	const count = (sql: string) => (db.raw.prepare(sql).get() as { n: number }).n;
	return { db, run, media, stores, ctx, count };
}

async function backup(ctx: BackupContext, target: 'r2' | 's3' = 'r2', mode?: BackupMode) {
	const started = await startBackup(ctx, { siteId: 'site-aaa1', target, source: 'manual', userId: 'u1', mode });
	const done = await advanceRun(ctx, started.id, wide());
	expect(done?.state, done?.error ?? '').toBe('done');
	return started.snapshotId;
}

describe('sauvegarde', () => {
	it('copie les tables et les fichiers du site, manifeste écrit en dernier', async () => {
		const { ctx, stores } = setup();
		const id = await backup(ctx);
		const manifest = JSON.parse(stores.r2.objects.get(snapshotKey(id, 'manifest.json')) ?? '') as BackupManifest;
		expect(manifest).toMatchObject({ format: 'lightframe-backup', source: 'manual', files: 2, site: { id: 'site-aaa1', slug: 'galerie-exemple' } });
		expect(manifest.tables).toMatchObject({ sites: 1, pages: 1, page_versions: 1, posts: 1, inquiries: 1, site_members: 2, user: 2, account: 1 });
		expect(stores.r2.puts.at(-1)).toBe(snapshotKey(id, 'manifest.json'));
		expect(manifest).toMatchObject({ version: 2, mode: 'full', pool: fullPool(id) });
		expect([...stores.r2.objects.keys()].filter((key) => key.startsWith(fullPool(id)))).toHaveLength(2);
	});

	it('ne prend ni l’autre site, ni les sessions', async () => {
		const { ctx, stores } = setup();
		await backup(ctx);
		const everything = [...stores.r2.objects.values()].join('\n');
		expect(everything).toContain('hache-ana');
		expect(everything).toContain('visiteur@example.com');
		expect(everything).not.toContain('jeton-de-session');
		expect(everything).not.toContain('ailleurs@example.com');
		expect(everything).not.toContain('image-z');
	});

	it('reprend là où le budget l’a arrêtée', async () => {
		const { ctx, stores } = setup();
		const started = await startBackup(ctx, { siteId: 'site-aaa1', target: 'r2', source: 'manual', userId: 'u1' });
		const first = await advanceRun(ctx, started.id, { deadline: Date.now() + 60_000, files: 1 });
		expect(first).toMatchObject({ state: 'running', phase: 'files', filesDone: 1, filesTotal: 2 });
		expect(stores.r2.objects.has(snapshotKey(started.snapshotId, 'manifest.json'))).toBe(false);
		const second = await advanceRun(ctx, started.id, wide());
		expect(second).toMatchObject({ state: 'done', filesDone: 2 });
	});

	it('ne recopie pas un fichier déjà sauvegardé', async () => {
		const { ctx, stores, media } = setup();
		await backup(ctx);
		stores.r2.puts.length = 0;
		media.add('site-aaa1/c.png', 'image-c');
		await backup(ctx);
		expect(stores.r2.puts.filter((key) => key.startsWith('pools/'))).toHaveLength(1);
	});

	it('refuse deux exécutions en même temps sur un site', async () => {
		const { ctx } = setup();
		await startBackup(ctx, { siteId: 'site-aaa1', target: 'r2', source: 'manual', userId: 'u1' });
		await expect(startBackup(ctx, { siteId: 'site-aaa1', target: 's3', source: 'manual', userId: 'u1' })).rejects.toBeInstanceOf(BackupBusyError);
	});

	it('s’arrête sans échouer à la limite de sous-requêtes, échoue sur une vraie erreur', async () => {
		const { ctx, stores } = setup();
		const started = await startBackup(ctx, { siteId: 'site-aaa1', target: 'r2', source: 'manual', userId: 'u1' });
		stores.r2.fail = new Error('Too many subrequests.');
		expect(await advanceRun(ctx, started.id, wide())).toMatchObject({ state: 'running', phase: 'files' });
		stores.r2.fail = new Error('Stockage externe : envoi refusé (403).');
		expect(await advanceRun(ctx, started.id, wide())).toMatchObject({ state: 'failed', error: 'Stockage externe : envoi refusé (403).' });
		stores.r2.fail = undefined;
		await backup(ctx);
	});

	it('garde le nombre de sauvegardes demandé et retire les fichiers que plus rien ne cite', async () => {
		const { ctx, stores, media, run } = setup();
		run(`INSERT INTO backup_settings (site_id, keep_count) VALUES ('site-aaa1', 2)`);
		const first = await backup(ctx, 'r2', 'full');
		const oldFile = poolKey((await media.list('site-aaa1/')).find((file) => file.key === 'site-aaa1/b.png') as BackupFile, fullPool(first));
		media.files.delete('site-aaa1/b.png');
		await backup(ctx, 'r2', 'full');
		expect(stores.r2.objects.has(oldFile)).toBe(true);
		await backup(ctx, 'r2', 'full');
		expect((await listSnapshots(stores.r2)).map((manifest) => manifest.snapshotId)).not.toContain(first);
		expect(await listSnapshots(stores.r2)).toHaveLength(2);
		expect(stores.r2.objects.has(oldFile)).toBe(false);
	});

	it('laisse en place une sauvegarde récente encore en cours', async () => {
		const { ctx, stores } = setup();
		const started = await startBackup(ctx, { siteId: 'site-aaa1', target: 'r2', source: 'manual', userId: 'u1' });
		await advanceRun(ctx, started.id, { deadline: Date.now() + 60_000, files: 1 });
		await pruneStore(stores.r2, 1, new Date('2026-11-18T10:05:00Z'));
		expect(stores.r2.objects.has(snapshotKey(started.snapshotId, 'files.json'))).toBe(true);
		await pruneStore(stores.r2, 1, new Date('2026-11-25T10:05:00Z'));
		expect(stores.r2.objects.has(snapshotKey(started.snapshotId, 'files.json'))).toBe(false);
	});
});

describe('complètes et incrémentales', () => {
	it('une incrémentale n’ajoute que les fichiers nouveaux à la complète, une complète recopie tout', async () => {
		const { ctx, stores, media } = setup();
		const full = await backup(ctx, 'r2', 'full');
		stores.r2.puts.length = 0;
		media.add('site-aaa1/c.png', 'image-c');
		const incremental = await backup(ctx, 'r2', 'incremental');
		expect(stores.r2.puts.filter((key) => key.startsWith('pools/'))).toEqual([expect.stringMatching(new RegExp(`^${fullPool(full)}.*/c\\.png$`))]);
		const manifest = (await listSnapshots(stores.r2)).find((entry) => entry.snapshotId === incremental);
		expect(manifest).toMatchObject({ mode: 'incremental', base: full, pool: fullPool(full), files: 3 });

		stores.r2.puts.length = 0;
		const second = await backup(ctx, 'r2', 'full');
		expect(stores.r2.puts.filter((key) => key.startsWith(fullPool(second)))).toHaveLength(3);
	});

	it('une incrémentale sans complète devient complète', async () => {
		const { ctx, stores } = setup();
		const id = await backup(ctx, 'r2', 'incremental');
		expect((await listSnapshots(stores.r2))[0]).toMatchObject({ snapshotId: id, mode: 'full', pool: fullPool(id) });
		expect((await listRuns(ctx.dbs.content, 'site-aaa1'))[0]).toMatchObject({ mode: 'full', baseSnapshotId: null });
	});

	it('restaure une incrémentale seule, sans rejouer de chaîne', async () => {
		const { ctx, media, count, run } = setup();
		await backup(ctx, 'r2', 'full');
		media.add('site-aaa1/c.png', 'image-c');
		run(`INSERT INTO posts (id, site_id, title, slug) VALUES ('p2', 'site-aaa1', 'Nouveau', 'nouveau')`);
		const incremental = await backup(ctx, 'r2', 'incremental');
		run(`DELETE FROM posts WHERE site_id = 'site-aaa1'`);
		media.files.delete('site-aaa1/a.png');
		media.files.delete('site-aaa1/c.png');
		const started = await startRestore(ctx, { siteId: 'site-aaa1', target: 'r2', snapshotId: incremental, userId: 'u1' });
		expect(await advanceRun(ctx, started.id, wide())).toMatchObject({ state: 'done', error: null });
		expect(count(`SELECT COUNT(*) AS n FROM posts WHERE site_id = 'site-aaa1'`)).toBe(2);
		expect(media.files.get('site-aaa1/a.png')?.content).toBe('image-a');
		expect(media.files.get('site-aaa1/c.png')?.content).toBe('image-c');
	});

	it('restaure les dossiers de la médiathèque avec le rangement des fichiers', async () => {
		const { ctx, count, run } = setup();
		run(`INSERT INTO media_folders (id, site_id, parent_id, name, created_at) VALUES ('f1', 'site-aaa1', NULL, 'Artistes', '2026-11-30T10:00:00.000Z')`);
		run(`UPDATE media SET folder_id = 'f1' WHERE id = 'md1'`);
		const snapshot = await backup(ctx, 'r2', 'full');
		run(`DELETE FROM media_folders WHERE site_id = 'site-aaa1'`);
		run(`UPDATE media SET folder_id = NULL WHERE id = 'md1'`);
		const started = await startRestore(ctx, { siteId: 'site-aaa1', target: 'r2', snapshotId: snapshot, userId: 'u1' });
		expect(await advanceRun(ctx, started.id, wide())).toMatchObject({ state: 'done', error: null });
		expect(count(`SELECT COUNT(*) AS n FROM media_folders WHERE site_id = 'site-aaa1' AND name = 'Artistes'`)).toBe(1);
		expect(count(`SELECT COUNT(*) AS n FROM media WHERE id = 'md1' AND folder_id = 'f1'`)).toBe(1);
	});

	it('compte les complètes gardées ; une incrémentale part avec sa complète, sans emporter les fichiers d’une autre', async () => {
		const { ctx, stores, media, run } = setup();
		run(`INSERT INTO backup_settings (site_id, keep_count) VALUES ('site-aaa1', 1)`);
		const first = await backup(ctx, 'r2', 'full');
		const firstIncremental = await backup(ctx, 'r2', 'incremental');
		expect(await listSnapshots(stores.r2)).toHaveLength(2);
		const second = await backup(ctx, 'r2', 'full');
		media.add('site-aaa1/c.png', 'image-c');
		const secondIncremental = await backup(ctx, 'r2', 'incremental');
		const ids = (await listSnapshots(stores.r2)).map((manifest) => manifest.snapshotId);
		expect(ids).toEqual([secondIncremental, second]);
		expect(ids).not.toContain(first);
		expect(ids).not.toContain(firstIncremental);
		expect([...stores.r2.objects.keys()].some((key) => key.startsWith(fullPool(first)))).toBe(false);
		expect([...stores.r2.objects.keys()].filter((key) => key.startsWith(fullPool(second)))).toHaveLength(3);
	});

	it('garde restaurables les sauvegardes de version 1, rangées dans le stock commun', async () => {
		const { ctx, stores, media, count, run } = setup();
		const id = await backup(ctx, 'r2', 'full');
		// Réécrit la sauvegarde comme l'ancienne version la rangeait : fichiers sous `files/`, manifeste sans dossier.
		for (const [key, value] of [...stores.r2.objects]) {
			if (!key.startsWith(fullPool(id))) continue;
			stores.r2.objects.delete(key);
			stores.r2.objects.set(key.replace(fullPool(id), 'files/'), value);
		}
		const manifestKey = snapshotKey(id, 'manifest.json');
		const { mode: _mode, pool: _pool, ...legacy } = JSON.parse(stores.r2.objects.get(manifestKey) ?? '') as BackupManifest;
		stores.r2.objects.set(manifestKey, JSON.stringify({ ...legacy, version: 1 }));
		stores.r2.objects.delete(snapshotKey(id, 'plan.json'));

		// Pas de complète de version 2 : l'incrémentale suivante devient complète, la version 1 reste.
		const next = await backup(ctx, 'r2', 'incremental');
		expect((await listSnapshots(stores.r2)).find((manifest) => manifest.snapshotId === next)).toMatchObject({ mode: 'full' });
		run(`DELETE FROM pages WHERE site_id = 'site-aaa1'`);
		media.files.delete('site-aaa1/a.png');
		const started = await startRestore(ctx, { siteId: 'site-aaa1', target: 'r2', snapshotId: id, userId: 'u1' });
		expect(await advanceRun(ctx, started.id, wide())).toMatchObject({ state: 'done', error: null });
		expect(count(`SELECT COUNT(*) AS n FROM pages WHERE site_id = 'site-aaa1'`)).toBe(1);
		expect(media.files.get('site-aaa1/a.png')?.content).toBe('image-a');
	});

	it('refuse un manifeste dont le dossier des fichiers sort des sauvegardes', async () => {
		const { ctx, stores } = setup();
		const id = await backup(ctx, 'r2', 'full');
		const manifestKey = snapshotKey(id, 'manifest.json');
		const manifest = JSON.parse(stores.r2.objects.get(manifestKey) ?? '') as BackupManifest;
		stores.r2.objects.set(manifestKey, JSON.stringify({ ...manifest, pool: '../site-bbb2/' }));
		await expect(startRestore(ctx, { siteId: 'site-aaa1', target: 'r2', snapshotId: id, userId: 'u1' })).rejects.toMatchObject({ code: 'not_backup' });
	});
});

describe('restauration', () => {
	async function damaged() {
		const env = setup();
		const id = await backup(env.ctx);
		env.run(`DELETE FROM pages WHERE id = 'pg1'`);
		env.run(`DELETE FROM page_versions WHERE id = 'v1'`);
		env.run(`UPDATE sites SET name = 'Piraté' WHERE id = 'site-aaa1'`);
		env.run(`INSERT INTO posts (id, site_id, title, slug) VALUES ('p2', 'site-aaa1', 'Spam', 'spam')`);
		env.run(`DELETE FROM site_members WHERE id = 'm2'`);
		env.media.add('site-aaa1/a.png', 'image-remplacee');
		env.media.files.delete('site-aaa1/b.png');
		env.media.add('site-aaa1/intrus.png', 'fichier-intrus');
		return { ...env, id };
	}

	it('remet le site, ses fichiers et ses membres dans l’état sauvegardé', async () => {
		const { ctx, id, count, media, db } = await damaged();
		const started = await startRestore(ctx, { siteId: 'site-aaa1', target: 'r2', snapshotId: id, userId: 'u1' });
		expect(await advanceRun(ctx, started.id, wide())).toMatchObject({ state: 'done', kind: 'restore' });
		expect(count(`SELECT COUNT(*) AS n FROM pages WHERE site_id = 'site-aaa1' AND id = 'pg1'`)).toBe(1);
		expect(count(`SELECT COUNT(*) AS n FROM page_versions WHERE id = 'v1'`)).toBe(1);
		expect(count(`SELECT COUNT(*) AS n FROM posts WHERE site_id = 'site-aaa1'`)).toBe(1);
		expect(count(`SELECT COUNT(*) AS n FROM site_members WHERE site_id = 'site-aaa1'`)).toBe(2);
		expect((db.raw.prepare(`SELECT name FROM sites WHERE id = 'site-aaa1'`).get() as { name: string }).name).toBe('Galerie Exemple');
		expect(media.files.get('site-aaa1/a.png')?.content).toBe('image-a');
		expect(media.files.get('site-aaa1/b.png')?.content).toBe('image-b');
		expect(media.files.has('site-aaa1/intrus.png')).toBe(false);
	});

	it('ne réécrit aucun compte existant et ne déconnecte personne', async () => {
		const { ctx, id, count, run, db } = await damaged();
		run(`UPDATE user SET name = 'Nom changé' WHERE id = 'u1'`);
		run(`UPDATE account SET password = 'hache-change' WHERE id = 'a1'`);
		const started = await startRestore(ctx, { siteId: 'site-aaa1', target: 'r2', snapshotId: id, userId: 'u1' });
		expect(await advanceRun(ctx, started.id, wide())).toMatchObject({ state: 'done' });
		expect(count(`SELECT COUNT(*) AS n FROM session WHERE id = 'se1'`)).toBe(1);
		// Un compte présent n'est jamais réécrit : ni son nom, ni son mot de passe ne reviennent en arrière.
		expect((db.raw.prepare(`SELECT name FROM user WHERE id = 'u1'`).get() as { name: string }).name).toBe('Nom changé');
		expect((db.raw.prepare(`SELECT password FROM account WHERE id = 'a1'`).get() as { password: string }).password).toBe('hache-change');
	});

	it('ne touche pas l’autre site de l’instance', async () => {
		const { ctx, id, count, media } = await damaged();
		const started = await startRestore(ctx, { siteId: 'site-aaa1', target: 'r2', snapshotId: id, userId: 'u1' });
		await advanceRun(ctx, started.id, wide());
		expect(count(`SELECT COUNT(*) AS n FROM pages WHERE site_id = 'site-bbb2'`)).toBe(1);
		expect(count(`SELECT COUNT(*) AS n FROM site_members WHERE site_id = 'site-bbb2'`)).toBe(1);
		expect(media.files.get('site-bbb2/z.png')?.content).toBe('image-z');
	});

	it('garde d’abord l’état actuel, qui reste restaurable', async () => {
		const { ctx, id, stores, count } = await damaged();
		const started = await startRestore(ctx, { siteId: 'site-aaa1', target: 'r2', snapshotId: id, userId: 'u1' });
		await advanceRun(ctx, started.id, wide());
		const guard = (await listSnapshots(stores.r2)).find((manifest) => manifest.source === 'pre-restore');
		expect(guard).toBeDefined();
		const back = await startRestore(ctx, { siteId: 'site-aaa1', target: 'r2', snapshotId: guard?.snapshotId ?? '', userId: 'u1' });
		expect(await advanceRun(ctx, back.id, wide())).toMatchObject({ state: 'done' });
		expect(count(`SELECT COUNT(*) AS n FROM posts WHERE site_id = 'site-aaa1' AND id = 'p2'`)).toBe(1);
		expect((await listRuns(ctx.dbs.content, 'site-aaa1')).filter((entry) => entry.source === 'pre-restore')).toHaveLength(2);
	});

	it('avance en plusieurs fois sans rien écrire dans les tables avant la fin des fichiers', async () => {
		const { ctx, id, count } = await damaged();
		const started = await startRestore(ctx, { siteId: 'site-aaa1', target: 'r2', snapshotId: id, userId: 'u1' });
		let state = await advanceRun(ctx, started.id, { deadline: Date.now() + 60_000, files: 1 });
		expect(state?.state).toBe('running');
		expect(count(`SELECT COUNT(*) AS n FROM pages WHERE site_id = 'site-aaa1'`)).toBe(0);
		for (let turn = 0; turn < 10 && state?.state === 'running'; turn += 1) {
			state = await advanceRun(ctx, started.id, { deadline: Date.now() + 60_000, files: 1 });
		}
		expect(state?.state).toBe('done');
		expect(count(`SELECT COUNT(*) AS n FROM pages WHERE site_id = 'site-aaa1'`)).toBe(1);
	});

	it('laisse administrateur le compte qui restaure, même absent de la sauvegarde', async () => {
		const { ctx, id, db, run } = await damaged();
		run(`INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('u3', 'Secours', 'secours@example.com', 1, 0, 0)`);
		run(`INSERT INTO site_members (id, site_id, user_id, role) VALUES ('m3', 'site-aaa1', 'u3', 'admin')`);
		const started = await startRestore(ctx, { siteId: 'site-aaa1', target: 'r2', snapshotId: id, userId: 'u3' });
		await advanceRun(ctx, started.id, wide());
		const roles = db.raw.prepare(`SELECT user_id, role FROM site_members WHERE site_id = 'site-aaa1' ORDER BY user_id`).all();
		expect(roles.map((row) => ({ ...(row as object) }))).toEqual([
			{ user_id: 'u1', role: 'owner' },
			{ user_id: 'u2', role: 'editor' },
			{ user_id: 'u3', role: 'admin' }
		]);
	});

	it('restaure sur une instance neuve en remplaçant l’identifiant du site partout', async () => {
		const { ctx, id, stores } = await damaged();
		const fresh = setup();
		fresh.run(`DELETE FROM pages`);
		fresh.run(`DELETE FROM posts`);
		fresh.run(`DELETE FROM page_versions`);
		fresh.run(`DELETE FROM inquiries`);
		fresh.run(`DELETE FROM media`);
		fresh.run(`DELETE FROM site_members`);
		fresh.run(`DELETE FROM sites`);
		fresh.run(`DELETE FROM user WHERE id <> 'u9'`);
		fresh.run(`DELETE FROM account`);
		fresh.run(`INSERT INTO sites (id, user_id, name, slug, custom_domain) VALUES ('site-neuf', 'u9', 'Vide', 'vide', 'exemple.test')`);
		fresh.run(`INSERT INTO site_members (id, site_id, user_id, role) VALUES ('m8', 'site-neuf', 'u9', 'owner')`);
		fresh.media.files.clear();
		const freshCtx: BackupContext = { ...fresh.ctx, store: async () => stores.r2 };
		const started = await startRestore(freshCtx, { siteId: 'site-neuf', target: 'r2', snapshotId: id, userId: 'u9' });
		expect(await advanceRun(freshCtx, started.id, wide())).toMatchObject({ state: 'done', error: null });
		const db = fresh.db;
		const site = db.raw.prepare(`SELECT name, slug, custom_domain, user_id FROM sites WHERE id = 'site-neuf'`).get();
		expect({ ...(site as object) }).toEqual({ name: 'Galerie Exemple', slug: 'vide', custom_domain: 'exemple.test', user_id: 'u9' });
		const page = db.raw.prepare(`SELECT content FROM pages WHERE site_id = 'site-neuf'`).get() as { content: string };
		expect(page.content).toContain('/r2/site-neuf/a.png');
		expect(fresh.media.files.get('site-neuf/a.png')?.content).toBe('image-a');
		expect({ ...(db.raw.prepare(`SELECT filename, url FROM media WHERE site_id = 'site-neuf'`).get() as object) }).toEqual({ filename: 'site-neuf/a.png', url: '/r2/site-neuf/a.png' });
		expect(db.raw.prepare(`SELECT email FROM user ORDER BY email`).all().map((row) => (row as { email: string }).email)).toEqual([
			'ailleurs@example.com',
			'ana@example.com',
			'noah@example.com'
		]);
		// L'ancien propriétaire (u1) ne revient pas sur la nouvelle instance : seul le nouveau peut l'inviter.
		expect(db.raw.prepare(`SELECT user_id, role FROM site_members WHERE site_id = 'site-neuf' ORDER BY user_id`).all().map((row) => ({ ...(row as object) }))).toEqual([
			{ user_id: 'u2', role: 'editor' },
			{ user_id: 'u9', role: 'owner' }
		]);
		void ctx;
	});

	it('refuse de remettre la sauvegarde d’un site sur un autre site de la même instance', async () => {
		const { ctx, id } = await damaged();
		await expect(startRestore(ctx, { siteId: 'site-bbb2', target: 'r2', snapshotId: id, userId: 'u9' })).rejects.toMatchObject({ code: 'foreign_site' });
	});

	it('rattache un membre au compte qui porte déjà son adresse', async () => {
		const { ctx, id, db, run } = await damaged();
		run(`DELETE FROM user WHERE id = 'u2'`);
		run(`INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('autre-id', 'Homonyme', 'noah@example.com', 1, 0, 0)`);
		const started = await startRestore(ctx, { siteId: 'site-aaa1', target: 'r2', snapshotId: id, userId: 'u1' });
		expect(await advanceRun(ctx, started.id, wide())).toMatchObject({ state: 'done' });
		expect(db.raw.prepare(`SELECT id FROM user WHERE email = 'noah@example.com'`).all().map((row) => ({ ...(row as object) }))).toEqual([{ id: 'autre-id' }]);
		expect(db.raw.prepare(`SELECT user_id, role FROM site_members WHERE site_id = 'site-aaa1' AND role = 'editor'`).all().map((row) => ({ ...(row as object) }))).toEqual([{ user_id: 'autre-id', role: 'editor' }]);
	});

	it('refuse une sauvegarde absente et s’interrompt tant que rien n’est écrit', async () => {
		const { ctx, id } = await damaged();
		await expect(startRestore(ctx, { siteId: 'site-aaa1', target: 'r2', snapshotId: '20260101T000000Z-00000000', userId: 'u1' })).rejects.toMatchObject({ code: 'incomplete' });
		const started = await startRestore(ctx, { siteId: 'site-aaa1', target: 'r2', snapshotId: id, userId: 'u1' });
		await cancelSiteRuns(ctx, 'site-aaa1');
		expect((await listRuns(ctx.dbs.content, 'site-aaa1')).filter((entry) => entry.state === 'running')).toHaveLength(0);
	});
});

describe('archive envoyée', () => {
	it('n’accepte que les chemins d’une sauvegarde', () => {
		const id = '20261118T100000Z-abcdef12';
		expect(uploadKey(id, 'files.json')).toBe(`snapshots/${id}/files.json`);
		expect(uploadKey(id, 'data/pages.json')).toBe(`snapshots/${id}/data/pages.json`);
		expect(uploadKey(id, `files/${'a'.repeat(32)}/photo.png`)).toBe(`files/${'a'.repeat(32)}/photo.png`);
		for (const path of ['manifest.json', 'data/session.json', 'data/../x.json', 'files/../../site-bbb2/z.png', `files/${'a'.repeat(32)}/../x`, 'autre.txt']) {
			expect(uploadKey(id, path), path).toBeNull();
		}
	});

	it('devient restaurable une fois tous ses fichiers reçus', async () => {
		const { ctx, stores, count, run } = setup();
		const id = await backup(ctx);
		const upload = memoryStore();
		const newId = '20261119T090000Z-abcdef12';
		// Une archive range les fichiers sous `files/`, quel que soit leur dossier à la destination.
		const archivePath = (key: string) => (key.startsWith('pools/') ? key.replace(/^pools\/[^/]+\//, 'files/') : key.slice(snapshotKey(id, '').length));
		for (const [key, value] of stores.r2.objects) {
			if (key.endsWith('manifest.json') || key.endsWith('tables.json') || key.endsWith('plan.json')) continue;
			const target = uploadKey(newId, archivePath(key));
			expect(target, key).not.toBeNull();
			if (!key.endsWith('b.png')) upload.objects.set(target as string, value);
		}
		const manifestText = stores.r2.objects.get(snapshotKey(id, 'manifest.json')) ?? '';
		await expect(finishUpload(upload, newId, manifestText)).rejects.toMatchObject({ code: 'upload_incomplete', detail: '1' });
		await expect(finishUpload(upload, newId, '{"format":"autre"}')).rejects.toMatchObject({ code: 'not_backup' });
		for (const [key, value] of stores.r2.objects) if (key.endsWith('b.png')) upload.objects.set(archivePath(key), value);
		expect(await finishUpload(upload, newId, manifestText)).toMatchObject({ snapshotId: newId, source: 'upload', mode: 'full', pool: 'files/' });

		run(`DELETE FROM pages WHERE site_id = 'site-aaa1'`);
		const uploadCtx: BackupContext = { ...ctx, store: async () => upload };
		const started = await startRestore(uploadCtx, { siteId: 'site-aaa1', target: 'r2', snapshotId: newId, userId: 'u1' });
		expect(await advanceRun(uploadCtx, started.id, wide())).toMatchObject({ state: 'done', error: null });
		expect(count(`SELECT COUNT(*) AS n FROM pages WHERE site_id = 'site-aaa1'`)).toBe(1);
	});
});

describe('réglages et clé du stockage externe', () => {
	const input = {
		frequency: 'daily',
		fullFrequency: 'weekly',
		keepCount: 5,
		checkpointsEnabled: true,
		r2Enabled: true,
		s3Enabled: true,
		s3Endpoint: 'https://s3.exemple.test/',
		s3Region: 'eu',
		s3Bucket: 'sauvegardes',
		s3Prefix: '/lightframe//galerie/../x/',
		s3AccessKeyId: 'identifiant',
		s3Secret: 'cle-tres-secrete',
		notifyEmail: 'alerte@example.com'
	};

	it('chiffre la clé, ne la rend jamais, la garde quand le champ reste vide', async () => {
		const { db } = setup();
		await saveBackupSettings(db, 'site-aaa1', input, SECRET);
		const stored = db.raw.prepare(`SELECT s3_secret, s3_prefix, s3_endpoint FROM backup_settings WHERE site_id = 'site-aaa1'`).get() as Record<string, string>;
		expect(stored.s3_secret).not.toContain('cle-tres-secrete');
		expect(stored).toMatchObject({ s3_prefix: 'lightframe/galerie/x', s3_endpoint: 'https://s3.exemple.test' });
		const settings = await getBackupSettings(db, 'site-aaa1');
		expect(settings).toMatchObject({ frequency: 'daily', fullFrequency: 'weekly', keepCount: 5, s3HasSecret: true });
		expect(JSON.stringify(settings)).not.toContain('secrete');
		await saveBackupSettings(db, 'site-aaa1', { ...input, s3Secret: '', keepCount: 9 }, SECRET);
		expect(await getS3Config(db, 'site-aaa1', SECRET)).toMatchObject({ secretAccessKey: 'cle-tres-secrete', bucket: 'sauvegardes' });
	});

	it('garde l’ancienne colonne lisible par la version précédente (retour arrière)', async () => {
		const { db } = setup();
		await saveBackupSettings(db, 'site-aaa1', { ...input, frequency: 'hourly' }, SECRET);
		const row = db.raw.prepare(`SELECT frequency, incremental_frequency, full_frequency FROM backup_settings WHERE site_id = 'site-aaa1'`).get();
		// « hourly » n'existe pas dans l'ancienne colonne : la version précédente y lit « daily ».
		expect(row).toMatchObject({ frequency: 'daily', incremental_frequency: 'hourly', full_frequency: 'weekly' });
		expect((await getBackupSettings(db, 'site-aaa1')).frequency).toBe('hourly');
	});

	it('refuse des réglages incomplets ou dangereux', async () => {
		const { db } = setup();
		const cases: Array<[Partial<typeof input>, string]> = [
			// Une incrémentale ne se programme pas chaque mois, une complète ni chaque jour ni chaque heure.
			[{ frequency: 'monthly' }, 'frequency'],
			[{ fullFrequency: 'daily' }, 'frequency'],
			[{ fullFrequency: 'hourly' }, 'frequency'],
			[{ keepCount: 0 }, 'keep'],
			[{ s3Endpoint: 'http://s3.exemple.test' }, 'endpoint'],
			[{ s3Endpoint: 'https://cle:secret@s3.exemple.test' }, 'endpoint'],
			[{ s3Endpoint: 'https://127.0.0.1' }, 'endpoint'],
			[{ s3Endpoint: 'https://localhost' }, 'endpoint'],
			[{ s3Endpoint: 'https://stockage.internal' }, 'endpoint'],
			[{ s3Bucket: '../autre' }, 'bucket'],
			[{ s3Secret: '' }, 'credentials'],
			[{ notifyEmail: 'pas-une-adresse' }, 'email']
		];
		for (const [change, code] of cases) {
			await expect(saveBackupSettings(db, 'site-aaa1', { ...input, ...change }, SECRET)).rejects.toMatchObject({ code });
		}
		await expect(saveBackupSettings(db, 'site-aaa1', { ...input, frequency: 'x' }, SECRET)).rejects.toBeInstanceOf(BackupSettingsError);
	});

	it('ne déchiffre qu’avec le secret de l’instance', async () => {
		const sealed = await encryptSecret('valeur', SECRET);
		expect(await decryptSecret(sealed, SECRET)).toBe('valeur');
		expect(await encryptSecret('valeur', SECRET)).not.toBe(sealed);
		await expect(decryptSecret(sealed, `${SECRET}-autre`)).rejects.toMatchObject({ code: 'secret_unreadable' });
		await expect(encryptSecret('valeur', 'court')).rejects.toMatchObject({ code: 'no_secret' });
	});

	it('normalise l’adresse et le dossier', () => {
		expect(normalizeEndpoint(' https://s3.exemple.test/base/ ')).toBe('https://s3.exemple.test/base');
		expect(() => normalizeEndpoint('ftp://s3.exemple.test')).toThrow();
		expect(normalizePrefix(' a / ../b//c ')).toBe('a/b/c');
	});
});

describe('stockage externe compatible S3', () => {
	const config = { endpoint: 'https://s3.exemple.test', region: 'eu', bucket: 'sauvegardes', prefix: 'lightframe/galerie', accessKeyId: 'identifiant', secretAccessKey: 'cle' };

	it('signe ses requêtes et range sous le dossier demandé', async () => {
		const seen: Request[] = [];
		const store = s3Store(config, (async (request: Request) => {
			seen.push(request);
			return new Response('', { status: 200 });
		}) as typeof fetch);
		await store.put('snapshots/x/manifest.json', '{}', { contentType: 'application/json' });
		expect(seen[0].url).toBe('https://s3.exemple.test/sauvegardes/lightframe/galerie/snapshots/x/manifest.json');
		expect(seen[0].method).toBe('PUT');
		expect(seen[0].headers.get('authorization')).toMatch(/^AWS4-HMAC-SHA256 Credential=identifiant\/\d{8}\/eu\/s3\/aws4_request/);
		expect(seen[0].headers.get('authorization')).not.toContain('cle');
	});

	it('lit la liste page par page et rend les clés sans le dossier', async () => {
		const pages = [
			`<ListBucketResult><IsTruncated>true</IsTruncated><Contents><Key>lightframe/galerie/files/a/x&amp;y.png</Key><Size>12</Size></Contents><NextContinuationToken>suite</NextContinuationToken></ListBucketResult>`,
			`<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>lightframe/galerie/files/b/z.png</Key><Size>7</Size></Contents></ListBucketResult>`
		];
		const urls: string[] = [];
		const store = s3Store(config, (async (request: Request) => {
			urls.push(request.url);
			return new Response(pages[urls.length - 1], { status: 200 });
		}) as typeof fetch);
		expect(await store.list('files/')).toEqual([
			{ key: 'files/a/x&y.png', size: 12 },
			{ key: 'files/b/z.png', size: 7 }
		]);
		expect(urls[1]).toContain('continuation-token=suite');
	});

	it('rend null pour un objet absent et une erreur sans le texte du service pour un refus', async () => {
		const answers = [new Response('', { status: 404 }), new Response('<Error><Message>Access Denied</Message></Error>', { status: 403 })];
		const store = s3Store(config, (async () => answers.shift() as Response) as typeof fetch);
		expect(await store.get('absent')).toBeNull();
		await expect(store.get('interdit')).rejects.toMatchObject({ code: 's3_refused', detail: 'GET interdit (403)' });
	});
});

describe('sauvegardes programmées', () => {
	it('sait quand une sauvegarde est due', () => {
		const now = new Date('2026-11-18T10:00:00Z');
		expect(isDue('off', null, now)).toBe(false);
		expect(isDue('daily', null, now)).toBe(true);
		expect(isDue('daily', '2026-11-17T10:00:20Z', now)).toBe(true);
		expect(isDue('daily', '2026-11-17T12:00:00Z', now)).toBe(false);
		expect(isDue('weekly', '2026-11-12T10:00:00Z', now)).toBe(false);
		expect(isDue('weekly', '2026-11-11T10:00:10Z', now)).toBe(true);
		expect(isDue('hourly', '2026-11-18T09:20:00Z', now)).toBe(true);
		expect(isDue('hourly', '2026-11-18T09:40:00Z', now)).toBe(false);
		expect(isDue('monthly', '2026-10-25T10:00:00Z', now)).toBe(false);
		expect(isDue('monthly', '2026-10-19T10:00:00Z', now)).toBe(true);
	});

	it('ajoute une complète mensuelle aux incrémentales programmées seules', async () => {
		expect(effectiveFullFrequency('off', 'daily')).toBe('monthly');
		expect(effectiveFullFrequency('off', 'off')).toBe('off');
		expect(effectiveFullFrequency('weekly', 'hourly')).toBe('weekly');
		const { ctx, run, db } = setup();
		run(`INSERT INTO backup_settings (site_id, incremental_frequency, full_frequency, r2_enabled, s3_enabled) VALUES ('site-aaa1', 'weekly', 'off', 1, 0)`);
		const at = (iso: string): BackupContext => {
			let clock = Date.parse(iso);
			return { ...ctx, now: () => new Date((clock += 1000)) };
		};
		for (const day of ['2026-11-18', '2026-11-25', '2026-12-02', '2026-12-09', '2026-12-16', '2026-12-23']) await runScheduledBackups(at(`${day}T10:00:00Z`), wide());
		const modes = (db.raw.prepare(`SELECT mode FROM backup_runs WHERE site_id = 'site-aaa1' ORDER BY started_at`).all() as { mode: BackupMode }[]).map((row) => row.mode);
		expect(modes).toEqual(['full', 'incremental', 'incremental', 'incremental', 'incremental', 'full']);
	});

	it('lance une complète à son échéance, des incrémentales entre deux', async () => {
		const { ctx, run, stores, db } = setup();
		run(`INSERT INTO backup_settings (site_id, incremental_frequency, full_frequency, r2_enabled, s3_enabled) VALUES ('site-aaa1', 'daily', 'weekly', 1, 0)`);
		const modes = async () =>
			(await db.raw.prepare(`SELECT mode FROM backup_runs WHERE site_id = 'site-aaa1' ORDER BY started_at`).all() as { mode: BackupMode }[]).map((row) => row.mode);
		const at = (iso: string): BackupContext => {
			let clock = Date.parse(iso);
			return { ...ctx, now: () => new Date((clock += 1000)) };
		};
		await runScheduledBackups(at('2026-11-18T10:00:00Z'), wide());
		await runScheduledBackups(at('2026-11-18T11:00:00Z'), wide());
		await runScheduledBackups(at('2026-11-19T10:00:00Z'), wide());
		await runScheduledBackups(at('2026-11-25T10:00:00Z'), wide());
		expect(await modes()).toEqual(['full', 'incremental', 'full']);
		const manifests = await listSnapshots(stores.r2);
		expect(manifests.map((manifest) => manifest.mode)).toEqual(['full', 'incremental', 'full']);
		expect(manifests[1].base).toBe(manifests[2].snapshotId);
	});

	it('lance chaque destination à son tour, puis plus rien avant l’échéance suivante', async () => {
		const { ctx, run, stores } = setup();
		run(`INSERT INTO backup_settings (site_id, incremental_frequency, r2_enabled, s3_enabled) VALUES ('site-aaa1', 'daily', 1, 1)`);
		expect(await runScheduledBackups(ctx, wide())).toMatchObject({ started: 2, failed: [] });
		expect(await listSnapshots(stores.r2)).toHaveLength(1);
		expect(await listSnapshots(stores.s3)).toHaveLength(1);
		expect(await runScheduledBackups(ctx, wide())).toMatchObject({ started: 0, advanced: 0 });
	});

	it('reprend une sauvegarde en cours et signale celle qui échoue', async () => {
		const { ctx, run, stores } = setup();
		run(`INSERT INTO backup_settings (site_id, incremental_frequency, r2_enabled, s3_enabled) VALUES ('site-aaa1', 'daily', 1, 0)`);
		expect(await runScheduledBackups(ctx, { deadline: Date.now() + 60_000, files: 1 })).toMatchObject({ started: 1, failed: [] });
		expect(await listSnapshots(stores.r2)).toHaveLength(0);
		stores.r2.fail = new Error('Stockage plein.');
		const report = await runScheduledBackups(ctx, wide());
		expect(report.advanced).toBe(1);
		expect(report.failed).toHaveLength(1);
		expect(report.failed[0]).toMatchObject({ error: 'Stockage plein.', source: 'schedule' });
	});

	it('note un départ impossible au lieu de le taire', async () => {
		const { ctx, run } = setup();
		run(`INSERT INTO backup_settings (site_id, incremental_frequency, r2_enabled, s3_enabled) VALUES ('site-aaa1', 'weekly', 0, 1)`);
		const broken: BackupContext = {
			...ctx,
			store: async () => {
				throw new Error('Clé du stockage externe illisible.');
			}
		};
		const report = await runScheduledBackups(broken, wide());
		expect(report.failed[0]).toMatchObject({ state: 'failed', target: 's3', error: 'Clé du stockage externe illisible.' });
		expect(await runScheduledBackups(broken, wide())).toMatchObject({ started: 0, failed: [] });
	});
});

describe('sauvegarde fabriquée ou abîmée', () => {
	/** Réécrit une table de la sauvegarde, comme le ferait quelqu'un qui modifie l'archive avant de l'envoyer. */
	function tamper(store: ReturnType<typeof memoryStore>, id: string, table: string, change: (rows: Record<string, unknown>[]) => Record<string, unknown>[]) {
		const key = snapshotKey(id, `data/${table}.json`);
		const rows = change(JSON.parse(store.objects.get(key) ?? '[]') as Record<string, unknown>[]);
		store.objects.set(key, JSON.stringify(rows));
		const manifestKey = snapshotKey(id, 'manifest.json');
		const manifest = JSON.parse(store.objects.get(manifestKey) ?? '') as BackupManifest;
		manifest.tables[table] = rows.length;
		store.objects.set(manifestKey, JSON.stringify(manifest));
	}

	it('ne réécrit pas le mot de passe d’un compte d’un autre site et ne crée aucun compte hors du site', async () => {
		const { ctx, stores, db, run } = setup();
		run(`INSERT INTO account (id, accountId, providerId, userId, password, createdAt, updatedAt) VALUES ('a9', 'u9', 'credential', 'u9', 'hache-victime', 0, 0)`);
		const id = await backup(ctx);
		tamper(stores.r2, id, 'account', (rows) => [
			...rows,
			{ id: 'a9', accountId: 'u9', providerId: 'credential', userId: 'u9', password: 'hache-attaquant', createdAt: 0, updatedAt: 0 },
			{ id: 'a-neuf', accountId: 'u9', providerId: 'credential', userId: 'u9', password: 'hache-attaquant', createdAt: 0, updatedAt: 0 }
		]);
		tamper(stores.r2, id, 'user', (rows) => [
			...rows.map((row) => (row.id === 'u2' ? { ...row, twoFactorEnabled: 0, plan: 'business' } : row)),
			{ id: 'u9', name: 'Victime', email: 'ailleurs@example.com', emailVerified: 1, createdAt: 0, updatedAt: 0, plan: 'business', twoFactorEnabled: 0 },
			{ id: 'intrus', name: 'Intrus', email: 'intrus@example.com', emailVerified: 1, createdAt: 0, updatedAt: 0 }
		]);
		const started = await startRestore(ctx, { siteId: 'site-aaa1', target: 'r2', snapshotId: id, userId: 'u1' });
		expect(await advanceRun(ctx, started.id, wide())).toMatchObject({ state: 'done', error: null });
		expect(db.raw.prepare(`SELECT id, password FROM account WHERE userId = 'u9'`).all().map((row) => ({ ...(row as object) }))).toEqual([{ id: 'a9', password: 'hache-victime' }]);
		expect((db.raw.prepare(`SELECT COUNT(*) AS n FROM user WHERE id = 'intrus'`).get() as { n: number }).n).toBe(0);
		expect({ ...(db.raw.prepare(`SELECT plan FROM user WHERE id = 'u9'`).get() as object) }).not.toEqual({ plan: 'business' });
	});

	it('ne donne aucun rôle sur un autre site et ne fait pas d’un membre un propriétaire', async () => {
		const { ctx, stores, db } = setup();
		const id = await backup(ctx);
		tamper(stores.r2, id, 'site_members', (rows) => [
			...rows.map((row) => (row.user_id === 'u2' ? { ...row, role: 'owner' } : row)),
			{ id: 'm-vol', site_id: 'site-bbb2', user_id: 'u2', role: 'owner' }
		]);
		const started = await startRestore(ctx, { siteId: 'site-aaa1', target: 'r2', snapshotId: id, userId: 'u1' });
		expect(await advanceRun(ctx, started.id, wide())).toMatchObject({ state: 'done' });
		expect(db.raw.prepare(`SELECT user_id, role FROM site_members WHERE site_id = 'site-bbb2'`).all().map((row) => ({ ...(row as object) }))).toEqual([{ user_id: 'u9', role: 'owner' }]);
		expect(db.raw.prepare(`SELECT user_id, role FROM site_members WHERE site_id = 'site-aaa1' ORDER BY user_id`).all().map((row) => ({ ...(row as object) }))).toEqual([
			{ user_id: 'u1', role: 'owner' }
		]);
	});

	it('ne rend pas l’accès à l’ancien propriétaire après un transfert de propriété', async () => {
		const { ctx, db, run } = setup();
		const id = await backup(ctx);
		// u1, propriétaire au moment de la sauvegarde, a cédé le site à u2.
		run(`UPDATE sites SET user_id = 'u2' WHERE id = 'site-aaa1'`);
		run(`DELETE FROM site_members WHERE site_id = 'site-aaa1' AND user_id IN ('u1', 'u2')`);
		const started = await startRestore(ctx, { siteId: 'site-aaa1', target: 'r2', snapshotId: id, userId: 'u2' });
		expect(await advanceRun(ctx, started.id, wide())).toMatchObject({ state: 'done', error: null });
		const roles = db.raw.prepare(`SELECT user_id, role FROM site_members WHERE site_id = 'site-aaa1' ORDER BY user_id`).all().map((row) => ({ ...(row as object) }));
		expect(roles).toEqual([{ user_id: 'u2', role: 'owner' }]);
	});

	it('refuse d’écraser la page d’un autre site, sans rien modifier du site restauré', async () => {
		const { ctx, stores, db, run } = setup();
		const id = await backup(ctx);
		run(`UPDATE pages SET title = 'État d’avant la restauration' WHERE id = 'pg1'`);
		tamper(stores.r2, id, 'pages', (rows) => [...rows, { id: 'pg9', site_id: 'site-bbb2', title: 'Page volée', slug: 'volee' }]);
		const started = await startRestore(ctx, { siteId: 'site-aaa1', target: 'r2', snapshotId: id, userId: 'u1' });
		const failed = await advanceRun(ctx, started.id, wide());
		expect(failed).toMatchObject({ state: 'failed' });
		expect({ ...(db.raw.prepare(`SELECT site_id, title FROM pages WHERE id = 'pg9'`).get() as object) }).toEqual({ site_id: 'site-bbb2', title: 'Autre' });
		// Rien n'est passé : le site garde l'état qu'il avait avant la tentative.
		expect((db.raw.prepare(`SELECT title FROM pages WHERE id = 'pg1'`).get() as { title: string }).title).toBe('État d’avant la restauration');
		expect((db.raw.prepare(`SELECT COUNT(*) AS n FROM posts WHERE site_id = 'site-aaa1'`).get() as { n: number }).n).toBe(1);
		expect((await listRuns(ctx.dbs.content, 'site-aaa1')).some((entry) => entry.state === 'running')).toBe(false);
	});

	it('range dans le site restauré une ligne qui annonce un autre site', async () => {
		const { ctx, stores, db } = setup();
		const id = await backup(ctx);
		tamper(stores.r2, id, 'posts', (rows) => [...rows, { id: 'p-neuf', site_id: 'site-bbb2', title: 'Ailleurs', slug: 'ailleurs' }]);
		const started = await startRestore(ctx, { siteId: 'site-aaa1', target: 'r2', snapshotId: id, userId: 'u1' });
		expect(await advanceRun(ctx, started.id, wide())).toMatchObject({ state: 'done' });
		expect({ ...(db.raw.prepare(`SELECT site_id FROM posts WHERE id = 'p-neuf'`).get() as object) }).toEqual({ site_id: 'site-aaa1' });
	});

	it('refuse une liste de fichiers qui sort du site', async () => {
		const { ctx, stores } = setup();
		const id = await backup(ctx);
		const key = snapshotKey(id, 'files.json');
		const files = JSON.parse(stores.r2.objects.get(key) ?? '[]') as BackupFile[];
		for (const bad of ['site-bbb2/z.png', 'site-aaa1/../site-bbb2/z.png', 'site-aaa1/sous/dossier.png', 'site-aaa1/..', 'site-aaa1/.']) {
			stores.r2.objects.set(key, JSON.stringify([{ ...files[0], key: bad }]));
			const started = await startRestore(ctx, { siteId: 'site-aaa1', target: 'r2', snapshotId: id, userId: 'u1' });
			expect(await advanceRun(ctx, started.id, wide()), bad).toMatchObject({ state: 'failed', error: '@not_backup|' });
		}
	});

	it('s’arrête plutôt que de vider une table dont le fichier manque ou est tronqué', async () => {
		const { ctx, stores, count } = setup();
		const id = await backup(ctx);
		stores.r2.objects.delete(snapshotKey(id, 'data/pages.json'));
		let started = await startRestore(ctx, { siteId: 'site-aaa1', target: 'r2', snapshotId: id, userId: 'u1' });
		expect(await advanceRun(ctx, started.id, wide())).toMatchObject({ state: 'failed', error: `@incomplete|snapshots/${id}/data/pages.json` });
		stores.r2.objects.set(snapshotKey(id, 'data/pages.json'), '[]');
		started = await startRestore(ctx, { siteId: 'site-aaa1', target: 'r2', snapshotId: id, userId: 'u1' });
		expect(await advanceRun(ctx, started.id, wide())).toMatchObject({ state: 'failed', error: '@incomplete|data/pages.json' });
		expect(count(`SELECT COUNT(*) AS n FROM pages WHERE site_id = 'site-aaa1'`)).toBe(1);
	});

	it('ne retire pas la sauvegarde qu’une restauration est en train de remettre', async () => {
		const { ctx, stores } = setup();
		const id = await backup(ctx);
		const restore = async (snapshotId: string) => {
			const started = await startRestore(ctx, { siteId: 'site-aaa1', target: 'r2', snapshotId, userId: 'u1' });
			return advanceRun(ctx, started.id, wide());
		};
		await restore(id);
		await restore(id);
		const guards = (await listSnapshots(stores.r2)).filter((manifest) => manifest.source === 'pre-restore').map((manifest) => manifest.snapshotId);
		expect(guards).toHaveLength(2);
		// La plus ancienne des deux sauvegardes préalables : la troisième la ferait sortir du ménage.
		expect(await restore(guards[1])).toMatchObject({ state: 'done', error: null });
	});

	it('ne crée qu’une sauvegarde préalable quand deux exécutions avancent ensemble', async () => {
		const { ctx } = setup();
		const id = await backup(ctx);
		const started = await startRestore(ctx, { siteId: 'site-aaa1', target: 'r2', snapshotId: id, userId: 'u1' });
		await Promise.all([advanceRun(ctx, started.id, wide()), advanceRun(ctx, started.id, wide())]);
		let state = await advanceRun(ctx, started.id, wide());
		for (let turn = 0; turn < 5 && state?.state === 'running'; turn += 1) state = await advanceRun(ctx, started.id, wide());
		const runs = await listRuns(ctx.dbs.content, 'site-aaa1');
		expect(runs.filter((entry) => entry.source === 'pre-restore')).toHaveLength(1);
		expect(runs.some((entry) => entry.state === 'running')).toBe(false);
		expect(state).toMatchObject({ state: 'done' });
	});

	it('abandonne une exécution qui bute sans fin sur la limite de l’offre, et libère le site', async () => {
		const { ctx, stores } = setup();
		const started = await startBackup(ctx, { siteId: 'site-aaa1', target: 'r2', source: 'manual', userId: 'u1' });
		stores.r2.fail = new Error('Too many subrequests.');
		let state = await advanceRun(ctx, started.id, wide());
		for (let turn = 0; turn < 10 && state?.state === 'running'; turn += 1) state = await advanceRun(ctx, started.id, wide());
		expect(state).toMatchObject({ state: 'failed', error: '@stalled|' });
		stores.r2.fail = undefined;
		await backup(ctx);
	});

	it('ignore une sauvegarde au manifeste illisible au lieu de bloquer les suivantes', async () => {
		const { ctx, stores } = setup();
		const id = await backup(ctx);
		stores.r2.objects.set(snapshotKey(id, 'manifest.json'), '{ pas du json');
		await backup(ctx);
		expect(await listSnapshots(stores.r2)).toHaveLength(1);
	});
});
