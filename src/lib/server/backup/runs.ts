/**
 * LIGHTFRAME — Sauvegardes et restaurations, avancées par étapes.
 *
 * Un site peut porter des milliers de fichiers : une exécution s'arrête à la fin de son budget
 * (durée, nombre de fichiers, limite de sous-requêtes de l'offre Cloudflare) et note où reprendre.
 * La page d'admin ouverte et la tâche horaire relancent l'étape suivante.
 *
 *   sauvegarde   : data (tables, liste des fichiers) → files (copie) → finish (manifeste, ménage)
 *   restauration : guard (sauvegarde de l'état actuel) → files → data → clean (fichiers en trop)
 *
 * Une complète range ses fichiers dans un dossier neuf, `pools/<complète>/` : chacune est une copie
 * indépendante. Une incrémentale s'appuie sur la dernière complète et n'y ajoute que les fichiers
 * qui manquent ; elle se restaure seule, sans rejouer de chaîne.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import { BackupError, encodeBackupError } from './errors.js';
import {
	BACKUP_FORMAT,
	BACKUP_TABLES,
	BACKUP_VERSION,
	fullPool,
	isBackupTable,
	isPool,
	isSnapshotId,
	LEGACY_POOL,
	newSnapshotId,
	poolKey,
	snapshotKey,
	type BackupFile,
	type BackupManifest,
	type BackupMode,
	type BackupSource,
	type BackupTarget,
	type CheckpointReason,
	type Row
} from './format.js';
import { readTable, restoreTables, type BackupDatabases } from './snapshot.js';
import { readText, type BackupStore } from './store.js';

/** Ce que le moteur attend du bucket des médias du site. */
export interface MediaBucket {
	list(prefix: string): Promise<BackupFile[]>;
	get(key: string): Promise<{ body: ReadableStream; size: number } | null>;
	etag(key: string): Promise<string | null>;
	put(key: string, body: ReadableStream, file: BackupFile): Promise<void>;
	delete(keys: string[]): Promise<void>;
}

export interface BackupContext {
	dbs: BackupDatabases;
	media: MediaBucket;
	/** Destination d'un site ; lève une erreur claire si elle n'est pas configurée. */
	store(siteId: string, target: BackupTarget): Promise<BackupStore>;
	now(): Date;
}

export interface Budget {
	/** Heure limite de l'exécution, en millisecondes. */
	deadline: number;
	/** Fichiers encore copiables dans cette exécution ; décompté au fil des copies. */
	files: number;
}

export type RunKind = 'backup' | 'restore';
export type RunState = 'running' | 'done' | 'failed';

export interface BackupRun {
	id: string;
	siteId: string;
	kind: RunKind;
	target: BackupTarget;
	source: BackupSource;
	/** Mode demandé au départ, puis celui retenu : une incrémentale sans complète devient complète. */
	mode: BackupMode;
	baseSnapshotId: string | null;
	/** Motif d'un point de restauration ; null pour les autres sauvegardes. */
	reason: CheckpointReason | null;
	snapshotId: string;
	state: RunState;
	phase: string;
	filesTotal: number;
	filesDone: number;
	bytesTotal: number;
	error: string | null;
	createdBy: string | null;
	startedAt: string;
	updatedAt: string;
	finishedAt: string | null;
}

interface Cursor {
	index?: number;
	missing?: string[];
	guardRunId?: string;
	/** Dossier des fichiers de la sauvegarde à la destination. */
	pool?: string;
	/** Étapes arrêtées par la limite de sous-requêtes sans avoir avancé. */
	stalls?: number;
}

type RunRow = {
	id: string;
	site_id: string;
	kind: RunKind;
	target: BackupTarget;
	source: BackupSource;
	mode: BackupMode;
	base_snapshot_id: string | null;
	reason: CheckpointReason | null;
	snapshot_id: string;
	state: RunState;
	phase: string;
	cursor: string;
	files_total: number;
	files_done: number;
	bytes_total: number;
	error: string | null;
	created_by: string | null;
	started_at: string;
	updated_at: string;
	finished_at: string | null;
};

/** `version` : horodatage lu en base, pour ne pas écraser l'écriture d'une autre exécution de la même étape. */
type Working = BackupRun & { cursor: Cursor; version: string };

function fromRow(row: RunRow): Working {
	return {
		id: row.id,
		siteId: row.site_id,
		kind: row.kind,
		target: row.target,
		source: row.source,
		mode: row.mode,
		baseSnapshotId: row.base_snapshot_id,
		reason: row.reason ?? null,
		snapshotId: row.snapshot_id,
		state: row.state,
		phase: row.phase,
		cursor: JSON.parse(row.cursor) as Cursor,
		version: row.updated_at,
		filesTotal: row.files_total,
		filesDone: row.files_done,
		bytesTotal: row.bytes_total,
		error: row.error,
		createdBy: row.created_by,
		startedAt: row.started_at,
		updatedAt: row.updated_at,
		finishedAt: row.finished_at
	};
}

function publicRun({ cursor: _cursor, version: _version, ...run }: Working): BackupRun {
	return run;
}

async function loadRun(db: D1Like, runId: string): Promise<Working | null> {
	const row = await db.prepare('SELECT * FROM backup_runs WHERE id = ?1').bind(runId).first<RunRow>();
	return row ? fromRow(row) : null;
}

/** Une autre exécution a écrit cette étape entre-temps (deux onglets, ou la page et la tâche horaire). */
class RunConflict extends Error {}

function changedRows(result: unknown): number {
	const outcome = result as { meta?: { changes?: unknown }; changes?: unknown } | null;
	const changes = outcome?.meta?.changes ?? outcome?.changes;
	return typeof changes === 'number' ? changes : Number(changes ?? 0);
}

async function saveRun(ctx: BackupContext, run: Working): Promise<void> {
	const previous = run.version;
	let stamp = ctx.now().toISOString();
	// Deux écritures dans la même milliseconde garderaient la même version.
	if (stamp <= previous) stamp = new Date(Date.parse(previous) + 1).toISOString();
	run.updatedAt = stamp;
	const result = await ctx.dbs.content
		.prepare(
			`UPDATE backup_runs SET state = ?2, phase = ?3, cursor = ?4, files_total = ?5, files_done = ?6,
				bytes_total = ?7, error = ?8, updated_at = ?9, finished_at = ?10, mode = ?12, base_snapshot_id = ?13
			WHERE id = ?1 AND updated_at = ?11`
		)
		.bind(
			run.id,
			run.state,
			run.phase,
			JSON.stringify(run.cursor),
			run.filesTotal,
			run.filesDone,
			run.bytesTotal,
			run.error,
			run.updatedAt,
			run.finishedAt,
			previous,
			run.mode,
			run.baseSnapshotId
		)
		.run();
	if (changedRows(result) === 0) throw new RunConflict();
	run.version = run.updatedAt;
}

export async function getRun(db: D1Like, siteId: string, runId: string): Promise<BackupRun | null> {
	const run = await loadRun(db, runId);
	return run && run.siteId === siteId ? publicRun(run) : null;
}

export async function listRuns(db: D1Like, siteId: string, limit = 30): Promise<BackupRun[]> {
	const { results } = await db
		.prepare('SELECT * FROM backup_runs WHERE site_id = ?1 ORDER BY started_at DESC, id DESC LIMIT ?2')
		.bind(siteId, limit)
		.all<RunRow>();
	return (results ?? []).map((row) => publicRun(fromRow(row)));
}

/** Point pris par une restauration : il avance avec elle, pas tout seul. */
export function advancesWithRestore(run: Pick<BackupRun, 'source' | 'reason'>): boolean {
	return run.source === 'pre-restore' && (run.reason === null || run.reason === 'restore');
}

/** Exécutions en cours, toutes sauvegardes confondues (tâche horaire). */
export async function listRunningRuns(db: D1Like): Promise<BackupRun[]> {
	const { results } = await db
		.prepare("SELECT * FROM backup_runs WHERE state = 'running' ORDER BY started_at")
		.all<RunRow>();
	return (results ?? []).map((row) => publicRun(fromRow(row)));
}

/** Une sauvegarde ou une restauration est déjà en cours sur le site. */
export class BackupBusyError extends BackupError {
	constructor() {
		super('busy');
	}
}

/** La sauvegarde vient d'un autre site de cette instance : elle ne se restaure que sur lui. */
export class BackupForeignSiteError extends BackupError {
	constructor() {
		super('foreign_site');
	}
}

interface StartInput {
	siteId: string;
	target: BackupTarget;
	source: BackupSource;
	userId: string | null;
	/** Incrémentale par défaut : elle devient complète s'il n'existe encore aucune complète. */
	mode?: BackupMode;
	/** Motif d'un point de restauration (source `pre-restore`). */
	reason?: CheckpointReason;
}

export async function insertRun(
	ctx: BackupContext,
	input: StartInput & { kind: RunKind; snapshotId: string; phase: string; allowBusy?: boolean; id?: string }
): Promise<BackupRun> {
	if (!input.allowBusy) {
		const busy = await ctx.dbs.content
			.prepare("SELECT id FROM backup_runs WHERE site_id = ?1 AND state = 'running' LIMIT 1")
			.bind(input.siteId)
			.first<{ id: string }>();
		if (busy) throw new BackupBusyError();
	}
	const now = ctx.now().toISOString();
	const id = input.id ?? crypto.randomUUID();
	await ctx.dbs.content
		.prepare(
			`INSERT INTO backup_runs (id, site_id, kind, target, source, mode, snapshot_id, state, phase, cursor, created_by, started_at, updated_at, reason)
			VALUES (?1, ?2, ?3, ?4, ?5, ?10, ?6, 'running', ?7, '{}', ?8, ?9, ?9, ?11)`
		)
		.bind(
			id,
			input.siteId,
			input.kind,
			input.target,
			input.source,
			input.snapshotId,
			input.phase,
			input.userId,
			now,
			input.mode ?? 'incremental',
			input.reason ?? null
		)
		.run();
	const run = await loadRun(ctx.dbs.content, id);
	if (!run) throw new BackupError('internal', 'exécution introuvable juste après sa création');
	return publicRun(run);
}

/** Note une sauvegarde qui n'a pas pu démarrer (destination mal réglée), pour qu'elle se voie dans l'historique. */
export async function recordFailedStart(ctx: BackupContext, input: StartInput, message: string): Promise<BackupRun> {
	const now = ctx.now().toISOString();
	const id = crypto.randomUUID();
	await ctx.dbs.content
		.prepare(
			`INSERT INTO backup_runs (id, site_id, kind, target, source, mode, snapshot_id, state, phase, cursor, error, created_by, started_at, updated_at, finished_at, reason)
			VALUES (?1, ?2, 'backup', ?3, ?4, ?9, ?5, 'failed', 'data', '{}', ?6, ?7, ?8, ?8, ?8, ?10)`
		)
		.bind(id, input.siteId, input.target, input.source, newSnapshotId(ctx.now()), message, input.userId, now, input.mode ?? 'incremental', input.reason ?? null)
		.run();
	const run = await loadRun(ctx.dbs.content, id);
	if (!run) throw new BackupError('internal', 'exécution introuvable juste après sa création');
	return publicRun(run);
}

export async function startBackup(ctx: BackupContext, input: StartInput): Promise<BackupRun> {
	// La destination est vérifiée tout de suite : une erreur de réglage ne crée pas d'exécution.
	await ctx.store(input.siteId, input.target);
	return insertRun(ctx, { ...input, kind: 'backup', snapshotId: newSnapshotId(ctx.now()), phase: 'data' });
}

export async function startRestore(
	ctx: BackupContext,
	input: Omit<StartInput, 'source'> & { snapshotId: string; userId: string }
): Promise<BackupRun> {
	if (!isSnapshotId(input.snapshotId)) throw new BackupError('not_backup');
	const store = await ctx.store(input.siteId, input.target);
	const manifest = await readManifest(store, input.snapshotId);
	if (manifest.site.id !== input.siteId) {
		// Les lignes d'un site gardent leurs identifiants : les remettre ailleurs dans la même
		// instance écraserait celles du site d'origine.
		const origin = await ctx.dbs.content.prepare('SELECT id FROM sites WHERE id = ?1').bind(manifest.site.id).first<{ id: string }>();
		if (origin) throw new BackupForeignSiteError();
	}
	return insertRun(ctx, { ...input, source: 'manual', kind: 'restore', phase: 'guard' });
}

async function readJson<T>(store: BackupStore, key: string): Promise<T> {
	const text = await readText(store, key);
	if (text === null) throw new BackupError('incomplete', key);
	return JSON.parse(text) as T;
}

/** Manifeste d'une sauvegarde, ou null s'il est illisible : une sauvegarde abîmée ne bloque pas les autres. */
async function soundManifest(store: BackupStore, snapshotId: string): Promise<BackupManifest | null> {
	try {
		return await readManifest(store, snapshotId);
	} catch (cause) {
		if (cause instanceof BackupError || cause instanceof SyntaxError) return null;
		throw cause;
	}
}

export async function readManifest(store: BackupStore, snapshotId: string): Promise<BackupManifest> {
	const manifest = await readJson<BackupManifest>(store, snapshotKey(snapshotId, 'manifest.json'));
	if (manifest?.format !== BACKUP_FORMAT || !isSiteId(manifest.site?.id) || !isTableCounts(manifest.tables)) throw new BackupError('not_backup');
	if (!Array.isArray(manifest.missing)) manifest.missing = [];
	if (manifest.version > BACKUP_VERSION) {
		throw new BackupError('newer_version');
	}
	// Le dossier des fichiers ne peut désigner que le stock commun ou celui d'une complète.
	if (manifest.pool !== undefined && !isPool(manifest.pool)) throw new BackupError('not_backup');
	return manifest;
}

/** Identifiant de site plausible : assez long pour ne pas se confondre avec un morceau de texte du contenu. */
function isSiteId(value: unknown): value is string {
	return typeof value === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(value);
}

function isTableCounts(value: unknown): value is Record<string, number> {
	return (
		typeof value === 'object' &&
		value !== null &&
		Object.entries(value).every(([name, count]) => typeof name === 'string' && Number.isInteger(count) && (count as number) >= 0)
	);
}

/** Liste des fichiers d'une sauvegarde ; chaque clé doit désigner un fichier du site sauvegardé, rien d'autre. */
async function readFiles(store: BackupStore, manifest: BackupManifest): Promise<BackupFile[]> {
	const files = await readJson<BackupFile[]>(store, snapshotKey(manifest.snapshotId, 'files.json'));
	const prefix = `${manifest.site.id}/`;
	const sound =
		Array.isArray(files) &&
		files.every(
			(file) =>
				typeof file?.key === 'string' &&
				file.key.startsWith(prefix) &&
				/^[\w.-]+$/.test(file.key.slice(prefix.length)) &&
				// « . » ou « .. » : un stockage qui normalise les chemins remonterait d'un dossier.
				!/^\.+$/.test(file.key.slice(prefix.length)) &&
				typeof file.etag === 'string' &&
				/^[0-9a-f]{32}(-\d+)?$/.test(file.etag) &&
				Number.isInteger(file.size) &&
				file.size >= 0
		);
	if (!sound) throw new BackupError('not_backup');
	return files;
}

/** Sauvegardes entières présentes à une destination, de la plus récente à la plus ancienne. */
export async function listSnapshots(store: BackupStore): Promise<BackupManifest[]> {
	const objects = await store.list('snapshots/');
	const ids = objects
		.filter((object) => object.key.endsWith('/manifest.json'))
		.map((object) => object.key.split('/')[1])
		.filter(isSnapshotId)
		.sort()
		.reverse();
	const manifests: BackupManifest[] = [];
	for (const id of ids) {
		const manifest = await soundManifest(store, id);
		if (manifest) manifests.push(manifest);
	}
	return manifests;
}

const json = (value: unknown) => JSON.stringify(value);
const JSON_TYPE = 'application/json; charset=utf-8';

/** Dossier des fichiers d'une sauvegarde entière. */
const poolOf = (manifest: BackupManifest) => manifest.pool ?? LEGACY_POOL;

/** Dossier choisi par une sauvegarde encore en cours (`plan.json`, écrit avant ses fichiers). */
async function plannedPool(store: BackupStore, snapshotId: string): Promise<string> {
	const text = await readText(store, snapshotKey(snapshotId, 'plan.json'));
	if (text === null) return LEGACY_POOL;
	try {
		const { pool } = JSON.parse(text) as { pool?: unknown };
		return isPool(pool) ? pool : LEGACY_POOL;
	} catch (cause) {
		if (cause instanceof SyntaxError) return LEGACY_POOL;
		throw cause;
	}
}

/**
 * Dernière complète à laquelle une incrémentale ajoute ses fichiers : manuelle ou programmée.
 * Un point de restauration peut aussi s'appuyer sur un point complet : sans cela, un site jamais
 * sauvegardé recopierait tous ses fichiers à chaque point.
 */
async function latestFull(store: BackupStore, forCheckpoint: boolean): Promise<BackupManifest | null> {
	const manifests = await listSnapshots(store);
	return (
		manifests.find(
			(manifest) =>
				manifest.mode === 'full' &&
				manifest.pool === fullPool(manifest.snapshotId) &&
				(manifest.source === 'manual' || manifest.source === 'schedule' || (forCheckpoint && manifest.source === 'pre-restore'))
		) ?? null
	);
}

/** L'offre Cloudflare limite les appels par exécution : l'étape s'arrête et reprendra. */
function isSubrequestLimit(cause: unknown): boolean {
	return cause instanceof Error && /subrequest/i.test(cause.message);
}

async function backupData(ctx: BackupContext, run: Working, store: BackupStore): Promise<void> {
	const base = run.mode === 'incremental' ? await latestFull(store, run.source === 'pre-restore') : null;
	run.mode = base ? 'incremental' : 'full';
	run.baseSnapshotId = base?.snapshotId ?? null;
	const pool = base ? poolOf(base) : fullPool(run.snapshotId);
	// Écrit en premier : le ménage sait ainsi quel dossier une sauvegarde en cours utilise.
	await store.put(snapshotKey(run.snapshotId, 'plan.json'), json({ mode: run.mode, pool, base: run.baseSnapshotId }), { contentType: JSON_TYPE });
	const tables: Record<string, number> = {};
	for (const spec of BACKUP_TABLES) {
		const rows = await readTable(ctx.dbs, run.siteId, spec);
		tables[spec.name] = rows.length;
		await store.put(snapshotKey(run.snapshotId, `data/${spec.name}.json`), json(rows), { contentType: JSON_TYPE });
	}
	const files = await ctx.media.list(`${run.siteId}/`);
	await store.put(snapshotKey(run.snapshotId, 'files.json'), json(files), { contentType: JSON_TYPE });
	await store.put(snapshotKey(run.snapshotId, 'tables.json'), json(tables), { contentType: JSON_TYPE });
	run.filesTotal = files.length;
	run.bytesTotal = files.reduce((sum, file) => sum + file.size, 0);
	run.filesDone = 0;
	run.cursor = { index: 0, missing: [], pool };
	run.phase = 'files';
}

async function backupFiles(ctx: BackupContext, run: Working, store: BackupStore, budget: Budget): Promise<void> {
	const files = await readJson<BackupFile[]>(store, snapshotKey(run.snapshotId, 'files.json'));
	const pool = run.cursor.pool ?? LEGACY_POOL;
	const present = new Set((await store.list(pool)).map((object) => object.key));
	const missing = run.cursor.missing ?? [];
	let index = run.cursor.index ?? 0;
	try {
		while (index < files.length && budget.files > 0 && Date.now() < budget.deadline) {
			const file = files[index];
			const key = poolKey(file, pool);
			if (!present.has(key)) {
				const source = await ctx.media.get(file.key);
				if (source) {
					await store.put(key, source.body, { size: source.size, contentType: file.contentType });
					budget.files -= 1;
				} else {
					missing.push(file.key);
				}
			}
			index += 1;
		}
	} finally {
		run.cursor = { ...run.cursor, index, missing };
		run.filesDone = index;
	}
	if (index >= files.length) run.phase = 'finish';
}

/**
 * Points de restauration : gardés 30 jours, 10 au plus, et toujours les 2 derniers même plus vieux (voir keptGuards).
 * Une seule archive envoyée est gardée.
 */
export const KEEP_GUARDS = { min: 2, max: 10, days: 30 } as const;
const KEEP_UPLOADS = 1;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Une sauvegarde sans manifeste plus vieille que cela est un reste d'exécution interrompue. */
const STALE_MS = 2 * DAY_MS;

/**
 * Points de restauration gardés, du plus récent au plus ancien : les 2 derniers quoi qu'il arrive,
 * puis, parmi ceux des 30 derniers jours, le dernier de chaque motif (une série de retouches par
 * l'IA ne chasse pas le point pris avant une mise à jour), puis les plus récents, 10 au plus.
 */
function keptGuards(guards: readonly { id: string; reason: CheckpointReason; recent: boolean }[]): Set<string> {
	const kept = new Set<string>();
	const reasons = new Set<CheckpointReason>();
	for (const guard of guards.slice(0, KEEP_GUARDS.min)) {
		kept.add(guard.id);
		reasons.add(guard.reason);
	}
	const recent = guards.filter((guard) => guard.recent);
	for (const guard of recent) {
		if (kept.size >= KEEP_GUARDS.max) break;
		if (reasons.has(guard.reason)) continue;
		reasons.add(guard.reason);
		kept.add(guard.id);
	}
	for (const guard of recent) {
		if (kept.size >= KEEP_GUARDS.max) break;
		kept.add(guard.id);
	}
	return kept;
}

function snapshotTime(snapshotId: string): number {
	const stamp = snapshotId.slice(0, 16);
	return Date.parse(
		`${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}T${stamp.slice(9, 11)}:${stamp.slice(11, 13)}:${stamp.slice(13, 15)}Z`
	);
}

/** Retire les sauvegardes en trop, les restes d'exécutions interrompues et les fichiers que plus rien ne cite. */
export async function pruneStore(store: BackupStore, keepCount: number, now: Date, inUse: ReadonlySet<string> = new Set()): Promise<string[]> {
	const objects = await store.list('snapshots/');
	const byId = new Map<string, string[]>();
	for (const object of objects) {
		const id = object.key.split('/')[1];
		if (!isSnapshotId(id)) continue;
		byId.set(id, [...(byId.get(id) ?? []), object.key]);
	}
	const complete = [...byId.keys()].filter((id) => byId.get(id)?.some((key) => key.endsWith('/manifest.json'))).sort().reverse();
	const kept = new Set<string>();
	const manifests = new Map<string, BackupManifest>();
	const incrementals: BackupManifest[] = [];
	const seen = { full: 0, guard: 0, upload: 0 };
	const guards: { id: string; reason: CheckpointReason; recent: boolean }[] = [];
	for (const id of complete) {
		const manifest = await soundManifest(store, id);
		// Manifeste illisible : la sauvegarde ne se restaure plus, elle suit le sort des restes.
		if (!manifest) continue;
		manifests.set(id, manifest);
		const { source } = manifest;
		const group = source === 'pre-restore' ? 'guard' : source === 'upload' ? 'upload' : 'full';
		if (group === 'full' && manifest.mode === 'incremental') {
			incrementals.push(manifest);
			continue;
		}
		// Les complètes se comptent ; une sauvegarde de version 1 compte comme une complète.
		if (group === 'guard') {
			guards.push({ id, reason: manifest.reason ?? 'restore', recent: now.getTime() - snapshotTime(id) < KEEP_GUARDS.days * DAY_MS });
		} else if (seen[group] < (group === 'upload' ? KEEP_UPLOADS : keepCount)) {
			kept.add(id);
		}
		seen[group] += 1;
	}
	for (const id of keptGuards(guards)) kept.add(id);
	// Une incrémentale suit le sort de la complète sur laquelle elle s'appuie.
	for (const manifest of incrementals) {
		if (manifest.base && kept.has(manifest.base)) kept.add(manifest.snapshotId);
	}
	const removed: string[] = [];
	const doomed: string[] = [];
	for (const [id, keys] of byId) {
		// Une sauvegarde qu'une exécution écrit ou restaure en ce moment n'est jamais retirée.
		if (kept.has(id) || inUse.has(id)) continue;
		if (now.getTime() - snapshotTime(id) < STALE_MS && !complete.includes(id)) continue;
		doomed.push(...keys);
		removed.push(id);
	}
	// Un fichier est gardé tant qu'une sauvegarde restante, entière ou en cours, le cite.
	const cited = new Set<string>();
	for (const id of byId.keys()) {
		if (removed.includes(id)) continue;
		const text = await readText(store, snapshotKey(id, 'files.json'));
		if (text === null) continue;
		const manifest = manifests.get(id);
		const pool = manifest ? poolOf(manifest) : await plannedPool(store, id);
		for (const file of JSON.parse(text) as BackupFile[]) cited.add(poolKey(file, pool));
	}
	const stored = [...(await store.list(LEGACY_POOL)), ...(await store.list('pools/'))];
	doomed.push(...stored.map((object) => object.key).filter((key) => !cited.has(key)));
	if (doomed.length > 0) await store.delete(doomed);
	return removed;
}

async function backupFinish(ctx: BackupContext, run: Working, store: BackupStore, keepCount: number): Promise<void> {
	const site = await ctx.dbs.content
		.prepare('SELECT id, slug, name FROM sites WHERE id = ?1')
		.bind(run.siteId)
		.first<{ id: string; slug: string; name: string }>();
	if (!site) throw new BackupError('internal', 'site introuvable au moment d’écrire le manifeste');
	const manifest: BackupManifest = {
		format: BACKUP_FORMAT,
		version: BACKUP_VERSION,
		snapshotId: run.snapshotId,
		createdAt: ctx.now().toISOString(),
		source: run.source,
		site,
		tables: await readJson<Record<string, number>>(store, snapshotKey(run.snapshotId, 'tables.json')),
		files: run.filesTotal,
		bytes: run.bytesTotal,
		missing: run.cursor.missing ?? [],
		mode: run.mode,
		pool: run.cursor.pool ?? LEGACY_POOL,
		...(run.baseSnapshotId ? { base: run.baseSnapshotId } : {}),
		...(run.reason ? { reason: run.reason } : {})
	};
	await store.put(snapshotKey(run.snapshotId, 'manifest.json'), json(manifest), { contentType: JSON_TYPE });
	const { results: running } = await ctx.dbs.content
		.prepare("SELECT snapshot_id, base_snapshot_id FROM backup_runs WHERE site_id = ?1 AND state = 'running' AND id <> ?2")
		.bind(run.siteId, run.id)
		.all<{ snapshot_id: string; base_snapshot_id: string | null }>();
	// Ni les autres sauvegardes en cours, ni les complètes qu'elles complètent ne sont retirées. Celle-ci
	// a fini d'écrire : sa complète suit la règle commune, ses fichiers restent tant qu'elle les cite.
	const inUse = (running ?? []).flatMap((row) => [row.snapshot_id, ...(row.base_snapshot_id ? [row.base_snapshot_id] : [])]);
	await pruneStore(store, keepCount, ctx.now(), new Set([run.snapshotId, ...inUse]));
	run.phase = 'done';
	run.state = 'done';
	run.finishedAt = ctx.now().toISOString();
}

async function keepCountOf(ctx: BackupContext, siteId: string): Promise<number> {
	const row = await ctx.dbs.content
		.prepare('SELECT keep_count FROM backup_settings WHERE site_id = ?1')
		.bind(siteId)
		.first<{ keep_count: number }>();
	return row?.keep_count ?? 7;
}

const mediaKey = (file: BackupFile, sourceSiteId: string, siteId: string) => `${siteId}${file.key.slice(sourceSiteId.length)}`;

async function restoreGuard(ctx: BackupContext, run: Working, budget: Budget): Promise<void> {
	if (!run.cursor.guardRunId) {
		// L'état actuel est gardé dans le bucket du site avant d'être remplacé.
		await ctx.store(run.siteId, 'r2');
		// L'identifiant est réservé avant de créer la sauvegarde : si deux exécutions arrivent
		// ici ensemble, une seule l'emporte et une seule sauvegarde préalable existe.
		const guardId = crypto.randomUUID();
		run.cursor = { ...run.cursor, guardRunId: guardId };
		await saveRun(ctx, run);
		await insertRun(ctx, {
			id: guardId,
			siteId: run.siteId,
			target: 'r2',
			source: 'pre-restore',
			reason: 'restore',
			userId: run.createdBy,
			kind: 'backup',
			snapshotId: newSnapshotId(ctx.now()),
			phase: 'data',
			allowBusy: true
		});
	}
	const guard = await advanceRun(ctx, run.cursor.guardRunId as string, budget);
	if (guard?.state === 'failed') throw new BackupError('guard_failed', guard.error ?? '');
	if (guard?.state === 'done') {
		run.cursor = { ...run.cursor, index: 0 };
		run.phase = 'files';
	}
}

async function restoreFiles(ctx: BackupContext, run: Working, store: BackupStore, budget: Budget): Promise<void> {
	const manifest = await readManifest(store, run.snapshotId);
	const files = await readFiles(store, { ...manifest, snapshotId: run.snapshotId });
	const pool = poolOf(manifest);
	run.filesTotal = files.length;
	let index = run.cursor.index ?? 0;
	try {
		while (index < files.length && budget.files > 0 && Date.now() < budget.deadline) {
			const file = files[index];
			if (!manifest.missing.includes(file.key)) {
				const key = mediaKey(file, manifest.site.id, run.siteId);
				if ((await ctx.media.etag(key)) !== file.etag) {
					const saved = await store.get(poolKey(file, pool));
					if (!saved) throw new BackupError('incomplete', file.originalName || file.key);
					await ctx.media.put(key, saved.body, file);
					budget.files -= 1;
				}
			}
			index += 1;
		}
	} finally {
		run.cursor = { ...run.cursor, index };
		run.filesDone = index;
	}
	if (index >= files.length) run.phase = 'data';
}

async function restoreData(ctx: BackupContext, run: Working, store: BackupStore): Promise<void> {
	const manifest = await readManifest(store, run.snapshotId);
	const tables: Record<string, Row[]> = {};
	for (const spec of BACKUP_TABLES) {
		// Une table apparue après la sauvegarde n'y figure pas : elle est remise à vide.
		if (!(spec.name in manifest.tables)) {
			tables[spec.name] = [];
			continue;
		}
		// Une table annoncée doit être là, entière : sinon elle serait vidée sans rien remettre.
		const saved = await readJson<Row[]>(store, snapshotKey(run.snapshotId, `data/${spec.name}.json`));
		if (!Array.isArray(saved) || saved.length !== manifest.tables[spec.name] || saved.some((row) => typeof row !== 'object' || row === null)) {
			throw new BackupError('incomplete', `data/${spec.name}.json`);
		}
		tables[spec.name] = saved;
	}
	if (!run.createdBy) throw new BackupError('internal', 'restauration sans compte à l’origine');
	await restoreTables(ctx.dbs, {
		siteId: run.siteId,
		sourceSiteId: manifest.site.id,
		userId: run.createdBy,
		tables
	});
	run.phase = 'clean';
}

async function restoreClean(ctx: BackupContext, run: Working, store: BackupStore): Promise<void> {
	const manifest = await readManifest(store, run.snapshotId);
	const files = await readFiles(store, { ...manifest, snapshotId: run.snapshotId });
	const wanted = new Set(files.map((file) => mediaKey(file, manifest.site.id, run.siteId)));
	const present = await ctx.media.list(`${run.siteId}/`);
	// Les fichiers arrivés après la sauvegarde ne sont plus cités nulle part ; la sauvegarde
	// faite juste avant la restauration les contient.
	const extra = present.map((file) => file.key).filter((key) => !wanted.has(key));
	if (extra.length > 0) await ctx.media.delete(extra);
	run.phase = 'done';
	run.state = 'done';
	run.finishedAt = ctx.now().toISOString();
}

async function step(ctx: BackupContext, run: Working, budget: Budget): Promise<void> {
	if (run.kind === 'restore' && run.phase === 'guard') return restoreGuard(ctx, run, budget);
	const store = await ctx.store(run.siteId, run.target);
	if (run.kind === 'backup') {
		if (run.phase === 'data') return backupData(ctx, run, store);
		if (run.phase === 'files') return backupFiles(ctx, run, store, budget);
		if (run.phase === 'finish') return backupFinish(ctx, run, store, await keepCountOf(ctx, run.siteId));
	} else {
		if (run.phase === 'files') return restoreFiles(ctx, run, store, budget);
		if (run.phase === 'data') return restoreData(ctx, run, store);
		if (run.phase === 'clean') return restoreClean(ctx, run, store);
	}
	throw new BackupError('internal', `étape inconnue : ${run.kind}/${run.phase}`);
}

const MAX_STALLS = 6;
const progressOf = (run: Working) => `${run.phase}:${run.cursor.index ?? 0}:${run.cursor.guardRunId ?? ''}`;

/** Enregistre l'étape ; faux si une autre exécution l'a déjà écrite, auquel cas celle-ci s'efface. */
async function trySave(ctx: BackupContext, run: Working): Promise<boolean> {
	try {
		await saveRun(ctx, run);
		return true;
	} catch (cause) {
		if (cause instanceof RunConflict) return false;
		throw cause;
	}
}

async function getFresh(ctx: BackupContext, runId: string): Promise<BackupRun | null> {
	const run = await loadRun(ctx.dbs.content, runId);
	return run ? publicRun(run) : null;
}

/** Avance une exécution jusqu'à sa fin ou jusqu'au bout du budget, puis rend son état. */
export async function advanceRun(ctx: BackupContext, runId: string, budget: Budget): Promise<BackupRun | null> {
	const run = await loadRun(ctx.dbs.content, runId);
	if (!run) return null;
	while (run.state === 'running' && budget.files > 0 && Date.now() < budget.deadline) {
		const before = progressOf(run);
		try {
			await step(ctx, run, budget);
		} catch (cause) {
			if (cause instanceof RunConflict) return getFresh(ctx, runId);
			if (isSubrequestLimit(cause)) {
				// Reprise à la prochaine exécution ; sans progrès plusieurs fois de suite, l'offre
				// ne suffit pas à cette étape et l'exécution s'arrête au lieu de bloquer le site.
				const moved = before !== progressOf(run);
				run.cursor = { ...run.cursor, stalls: moved ? 0 : (run.cursor.stalls ?? 0) + 1 };
				if ((run.cursor.stalls ?? 0) >= MAX_STALLS) {
					run.state = 'failed';
					run.error = encodeBackupError(new BackupError('stalled'));
					run.finishedAt = ctx.now().toISOString();
				}
				if (!(await trySave(ctx, run))) return getFresh(ctx, runId);
				break;
			}
			run.state = 'failed';
			run.error = encodeBackupError(cause);
			run.finishedAt = ctx.now().toISOString();
		}
		if (!(await trySave(ctx, run))) return getFresh(ctx, runId);
		const after = progressOf(run);
		// Rien n'a bougé (sauvegarde préalable encore en cours) : la suite attend la prochaine exécution.
		if (before === after) break;
	}
	return publicRun(run);
}

/** Abandonne toutes les exécutions en cours d'un site, pour le libérer. */
export async function cancelSiteRuns(ctx: BackupContext, siteId: string): Promise<void> {
	const { results } = await ctx.dbs.content
		.prepare("SELECT id FROM backup_runs WHERE site_id = ?1 AND state = 'running'")
		.bind(siteId)
		.all<{ id: string }>();
	for (const row of results ?? []) await cancelRun(ctx, siteId, row.id);
}

/**
 * Abandonne une exécution bloquée. Les tables d'un site sont remplacées d'un seul tenant : une
 * restauration interrompue les laisse soit intactes, soit entièrement restaurées.
 */
export async function cancelRun(ctx: BackupContext, siteId: string, runId: string): Promise<void> {
	const run = await loadRun(ctx.dbs.content, runId);
	if (!run || run.siteId !== siteId || run.state !== 'running') return;
	run.state = 'failed';
	run.error = encodeBackupError(new BackupError('cancelled'));
	run.finishedAt = ctx.now().toISOString();
	if (!(await trySave(ctx, run))) return;
	if (run.cursor.guardRunId) await cancelRun(ctx, siteId, run.cursor.guardRunId);
}

/**
 * Copie tout de suite un fichier dans une sauvegarde en cours, avant qu'il soit supprimé ou remplacé :
 * sans cela, la copie des fichiers, qui avance par étapes, pourrait arriver après lui.
 * La sauvegarde doit avoir passé l'étape des données (dossier des fichiers choisi). Rend vrai si
 * le fichier est désormais dans la sauvegarde.
 */
export async function preserveFile(ctx: BackupContext, runId: string, key: string): Promise<boolean> {
	const run = await loadRun(ctx.dbs.content, runId);
	if (!run || run.kind !== 'backup' || run.state === 'failed' || !run.cursor.pool) return false;
	const store = await ctx.store(run.siteId, run.target);
	const files = await readJson<BackupFile[]>(store, snapshotKey(run.snapshotId, 'files.json'));
	const file = files.find((entry) => entry.key === key);
	// Fichier ajouté après le début de la sauvegarde : elle ne le connaît pas, il n'y a rien à garder.
	if (!file) return false;
	const target = poolKey(file, run.cursor.pool);
	if (await store.get(target).then(async (found) => (found ? (await found.body.cancel(), true) : false))) return true;
	// Déjà remplacé depuis la liste : la version que la sauvegarde attend n'existe plus.
	if ((await ctx.media.etag(key)) !== file.etag) return false;
	const source = await ctx.media.get(key);
	if (!source) return false;
	await store.put(target, source.body, { size: source.size, contentType: file.contentType });
	return true;
}

const POOL_PATH = /^files\/[0-9a-f]{32}(-\d+)?\/[\w.-]+$/;

/**
 * Emplacement, à la destination, d'un élément d'une archive envoyée ; null si le chemin n'est pas
 * celui d'une sauvegarde. Le manifeste, lui, passe par `finishUpload`.
 */
export function uploadKey(snapshotId: string, path: string): string | null {
	if (POOL_PATH.test(path)) return path;
	if (path === 'files.json') return snapshotKey(snapshotId, path);
	const table = path.match(/^data\/([A-Za-z_]+)\.json$/)?.[1];
	return table && isBackupTable(table) ? snapshotKey(snapshotId, path) : null;
}

/** Valide le manifeste d'une archive envoyée et l'écrit en dernier : la sauvegarde devient restaurable. */
export async function finishUpload(store: BackupStore, snapshotId: string, manifestText: string): Promise<BackupManifest> {
	let parsed: BackupManifest;
	try {
		parsed = JSON.parse(manifestText) as BackupManifest;
	} catch {
		throw new BackupError('not_backup');
	}
	if (parsed?.format !== BACKUP_FORMAT || !isSiteId(parsed.site?.id) || !isTableCounts(parsed.tables)) {
		throw new BackupError('not_backup');
	}
	if (parsed.version > BACKUP_VERSION) {
		throw new BackupError('newer_version');
	}
	const files = await readFiles(store, { ...parsed, snapshotId });
	const present = new Set((await store.list(LEGACY_POOL)).map((object) => object.key));
	const received = new Set((await store.list(snapshotKey(snapshotId, 'data/'))).map((object) => object.key));
	for (const table of Object.keys(parsed.tables)) {
		if (isBackupTable(table) && !received.has(snapshotKey(snapshotId, `data/${table}.json`))) throw new BackupError('incomplete', `data/${table}.json`);
	}
	const missing = Array.isArray(parsed.missing) ? parsed.missing.filter((key) => typeof key === 'string') : [];
	const absent = files.filter((file) => !missing.includes(file.key) && !present.has(poolKey(file)));
	if (absent.length > 0) throw new BackupError('upload_incomplete', String(absent.length));
	// Une archive range ses fichiers dans le stock commun : son manifeste ne choisit ni dossier ni complète.
	const { mode: _mode, pool: _pool, base: _base, ...rest } = parsed;
	const manifest: BackupManifest = { ...rest, snapshotId, source: 'upload', missing, mode: 'full', pool: LEGACY_POOL };
	await store.put(snapshotKey(snapshotId, 'manifest.json'), json(manifest), { contentType: JSON_TYPE });
	return manifest;
}
