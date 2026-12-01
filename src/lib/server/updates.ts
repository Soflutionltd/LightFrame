/**
 * LIGHTFRAME — Mises à jour de l'instance.
 *
 * Trois situations, selon ce que l'instance a reçu à son installation :
 *  - « fleet »  : instance de la flotte de l'éditeur (INSTANCE_SLUG). L'installation passe par le
 *    service central `lightframe-updater` (liaison UPDATER), qui lance le déploiement de ce site
 *    sur GitHub Actions ;
 *  - « self »   : instance auto-hébergée qui a un jeton Cloudflare (CF_UPDATE_TOKEN). Elle lit le
 *    manifeste signé de la distribution publique et installe la version elle-même par l'API de
 *    Cloudflare (voir self-update/engine.ts) ;
 *  - « manual » : instance auto-hébergée sans jeton. Elle annonce la version disponible ; la
 *    personne l'installe avec le script de l'archive.
 */

import { env } from 'cloudflare:workers';
import { getServerD1 } from '#lib/db/server.js';
import { m } from '#lib/paraglide/messages.js';
import { RELEASES_REPO } from '#lib/release/manifest.js';
import type { ReleaseManifest } from '#lib/release/manifest.js';
import { selfHostedUpdatePolicy, updateKind } from '#lib/utils/semver.js';
import type { CloudflareTarget } from './self-update/cloudflare.js';
import { fetchManifest, installLatest, SelfUpdateError } from './self-update/engine.js';

export type UpdateMode = 'fleet' | 'self' | 'manual';

export interface LatestRelease {
  version: string;
  name: string;
  /** Notes de version (Markdown). */
  notes: string;
  publishedAt: string;
  url: string;
  /** Nouveautés rédigées pour les clients, telles que rendues par le service central ; à valider avant usage. */
  highlights?: unknown;
}

export interface UpdateRun {
  id: number;
  status: 'queued' | 'in_progress' | 'completed';
  conclusion: 'success' | 'failure' | 'cancelled' | 'skipped' | null;
  createdAt: string;
  url: string;
  /** Cause d'un échec, rédigée pour l'administrateur (instance auto-hébergée). */
  detail?: string;
}

const AUTO_UPDATE_KEY = 'auto_update';
/** Mises à jour lancées par une instance auto-hébergée (JSON, les plus récentes d'abord). */
const SELF_RUNS_KEY = 'self_update_runs';
/** Dernière recherche automatique d'une version (date ISO). */
const SELF_CHECKED_KEY = 'self_update_checked_at';
/** Adresse publique vue lors de la dernière visite d'un administrateur : sert au contrôle après déploiement. */
const PUBLIC_ORIGIN_KEY = 'public_origin';
/** Verrou d'une installation en cours : une seule à la fois, clic et passage planifié confondus. */
const SELF_LOCK_KEY = 'self_update_lock';
const MANIFEST_CACHE_MS = 5 * 60 * 1000;
const AUTO_CHECK_EVERY_MS = 60 * 60 * 1000;
/** Au-delà, une mise à jour restée « en cours » est tenue pour interrompue. */
const RUN_TIMEOUT_MS = 20 * 60 * 1000;
const RUNS_KEPT = 5;

interface SelfRun extends UpdateRun {
  version: string;
}

let manifestCache: { value: ReleaseManifest; at: number } | null = null;

/** Version de LightFrame qui tourne sur cette instance. */
export function installedVersion(): string {
  return __LF_VERSION__;
}

/** Nom de l'instance dans la flotte, `null` hors flotte (auto-hébergement). */
export function instanceSlug(): string | null {
  const slug = env.INSTANCE_SLUG;
  return typeof slug === 'string' && slug.length > 0 ? slug : null;
}

/** Compte Cloudflare et Worker de cette instance, si elle a de quoi se mettre à jour elle-même. */
function selfTarget(): CloudflareTarget | null {
  const { CF_UPDATE_TOKEN: token, CF_ACCOUNT_ID: accountId, WORKER_NAME: workerName } = env;
  if (typeof token !== 'string' || typeof accountId !== 'string' || typeof workerName !== 'string') return null;
  if (!token || !accountId || !workerName) return null;
  return { token, accountId, workerName };
}

export function updateMode(): UpdateMode {
  if (instanceSlug() !== null) return 'fleet';
  return selfTarget() ? 'self' : 'manual';
}

async function readSetting(key: string): Promise<string | null> {
  const db = getServerD1();
  if (!db) throw new Error(m.upd_err_db_read());

  const row = await db.prepare('SELECT value FROM instance_settings WHERE key = ?').bind(key).first<{ value: string }>();
  return row?.value ?? null;
}

async function writeSetting(key: string, value: string): Promise<void> {
  const db = getServerD1();
  if (!db) throw new Error(m.upd_err_db_write());

  await db
    .prepare(
      `INSERT INTO instance_settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    )
    .bind(key, value, new Date().toISOString())
    .run();
}

/**
 * Réglage de l'instance. Tant que personne n'y a touché : activé dans la flotte, désactivé sur
 * une instance auto-hébergée, où rien ne s'installe seul sans que la personne l'ait choisi.
 */
export async function getAutoUpdate(): Promise<boolean> {
  const value = await readSetting(AUTO_UPDATE_KEY);
  return value === null ? instanceSlug() !== null : value === 'true';
}

export async function setAutoUpdate(enabled: boolean): Promise<void> {
  await writeSetting(AUTO_UPDATE_KEY, enabled ? 'true' : 'false');
}

function updater(): Fetcher {
  const binding = env.UPDATER as Fetcher | undefined;
  if (!binding) {
    throw new Error(m.upd_err_no_binding());
  }
  return binding;
}

/** Appel au service central (mises à jour, domaines) ; ses erreurs sont rédigées pour l'admin. */
export async function callUpdater<T>(path: string, init?: RequestInit): Promise<T> {
  // L'hôte est ignoré par une liaison de service : seul le chemin compte.
  const res = await updater().fetch(`https://updater${path}`, init);
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(body.error || m.upd_err_status({ status: res.status }));
  }
  return body;
}

/** Manifeste signé de la dernière version publique, gardé cinq minutes en mémoire. */
export async function latestManifest(): Promise<ReleaseManifest> {
  if (manifestCache && Date.now() - manifestCache.at < MANIFEST_CACHE_MS) return manifestCache.value;
  const value = await fetchManifest(fetch);
  manifestCache = { value, at: Date.now() };
  return value;
}

/** Message montré à l'administrateur pour un échec de mise à jour auto-hébergée. */
function selfUpdateMessage(error: unknown): string {
  if (!(error instanceof SelfUpdateError)) return error instanceof Error ? error.message : String(error);
  switch (error.code) {
    case 'manifest_unreachable':
      return m.upd_err_manifest_unreachable({ detail: error.detail });
    case 'manifest_signature':
      return m.upd_err_manifest_signature();
    case 'manifest_format':
    case 'archive':
      return m.upd_err_release_invalid();
    case 'up_to_date':
      return m.upd_err_up_to_date();
    case 'download':
      return m.upd_err_download({ detail: error.detail });
    case 'checksum':
      return m.upd_err_checksum();
    case 'reinstall':
      return m.upd_err_reinstall();
    case 'database':
    case 'cloudflare':
      return m.upd_err_cloudflare({ detail: error.detail });
    case 'rolled_back':
      return m.upd_err_rolled_back();
  }
}

async function readSelfRuns(): Promise<SelfRun[]> {
  const value = await readSetting(SELF_RUNS_KEY);
  return value ? (JSON.parse(value) as SelfRun[]) : [];
}

async function writeSelfRuns(runs: SelfRun[]): Promise<void> {
  await writeSetting(SELF_RUNS_KEY, JSON.stringify(runs.slice(0, RUNS_KEPT)));
}

/**
 * Clôt les mises à jour restées « en cours » : réussies si l'instance tourne dans la version
 * visée (c'est alors la nouvelle version qui le constate), échouées après le délai.
 */
async function settleSelfRuns(): Promise<SelfRun[]> {
  const runs = await readSelfRuns();
  let changed = false;
  for (const run of runs) {
    if (run.status === 'completed') continue;
    if (run.version === installedVersion()) {
      run.status = 'completed';
      run.conclusion = 'success';
      changed = true;
    } else if (Date.now() - Date.parse(run.createdAt) > RUN_TIMEOUT_MS) {
      run.status = 'completed';
      run.conclusion = 'failure';
      changed = true;
    }
  }
  if (changed) await writeSelfRuns(runs);
  return runs;
}

/**
 * Prend le verrou d'installation en une seule requête SQL : deux lancements simultanés ne peuvent
 * pas le prendre tous les deux. Un verrou plus vieux que le délai d'une mise à jour est repris.
 */
async function acquireSelfLock(): Promise<boolean> {
  const db = getServerD1();
  if (!db) throw new Error(m.upd_err_db_write());

  const now = new Date();
  // RETURNING ne rend une ligne que si le verrou a été posé ou repris.
  const taken = await db
    .prepare(
      `INSERT INTO instance_settings (key, value, updated_at) VALUES (?1, 'locked', ?2)
       ON CONFLICT(key) DO UPDATE SET updated_at = excluded.updated_at WHERE instance_settings.updated_at < ?3
       RETURNING key`
    )
    .bind(SELF_LOCK_KEY, now.toISOString(), new Date(now.getTime() - RUN_TIMEOUT_MS).toISOString())
    .first<{ key: string }>();
  return taken !== null;
}

async function releaseSelfLock(): Promise<void> {
  const db = getServerD1();
  if (!db) throw new Error(m.upd_err_db_write());
  await db.prepare('DELETE FROM instance_settings WHERE key = ?').bind(SELF_LOCK_KEY).run();
}

async function appliedMigrations(): Promise<string[]> {
  const db = env.AUTH_DB;
  if (!db) throw new Error(m.upd_err_db_read());
  const { results } = await db.prepare('SELECT name FROM d1_migrations').all<{ name: string }>();
  return results.map((row) => row.name);
}

/** Installe la dernière version publiée sur cette instance auto-hébergée. */
async function runSelfUpdate(origin: string | null): Promise<string> {
  const target = selfTarget();
  if (!target) throw new Error(m.upd_err_no_token());
  if (!(await acquireSelfLock())) throw new Error(m.upd_err_busy());

  try {
    const runs = await settleSelfRuns();
    if (runs.some((run) => run.status !== 'completed')) throw new Error(m.upd_err_busy());

    let manifest: ReleaseManifest;
    try {
      manifest = await fetchManifest(fetch);
    } catch (error) {
      throw new Error(selfUpdateMessage(error), { cause: error });
    }
    if (!updateKind(installedVersion(), manifest.version)) throw new Error(m.upd_err_up_to_date());

    const run: SelfRun = {
      id: Date.now(),
      status: 'in_progress',
      conclusion: null,
      createdAt: new Date().toISOString(),
      url: releaseUrl(manifest.version),
      version: manifest.version
    };
    await writeSelfRuns([run, ...runs]);

    try {
      const outcome = await installLatest(
        {
          target,
          installed: installedVersion(),
          appliedMigrations,
          origin,
          fetcher: fetch,
          sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms))
        },
        manifest
      );
      if (outcome === 'confirmed') {
        run.status = 'completed';
        run.conclusion = 'success';
        await writeSelfRuns([run, ...runs]);
      }
      return manifest.version;
    } catch (error) {
      const detail = selfUpdateMessage(error);
      run.status = 'completed';
      run.conclusion = 'failure';
      run.detail = detail;
      await writeSelfRuns([run, ...runs]);
      throw new Error(detail, { cause: error });
    }
  } finally {
    await releaseSelfLock();
  }
}

function releaseUrl(version: string): string {
  return `https://github.com/${RELEASES_REPO}/releases/tag/v${version}`;
}

/** Retient l'adresse publique de l'instance (visite d'un administrateur) pour le contrôle après déploiement. */
export async function rememberPublicOrigin(origin: string): Promise<void> {
  if ((await readSetting(PUBLIC_ORIGIN_KEY)) !== origin) await writeSetting(PUBLIC_ORIGIN_KEY, origin);
}

/**
 * Passage planifié d'une instance auto-hébergée : clôt les mises à jour en attente puis, une fois
 * par heure et si la case est cochée, installe la version disponible.
 */
export async function runScheduledSelfUpdate(): Promise<{ status: 'skipped' | 'idle' | 'installed'; version?: string }> {
  if (updateMode() !== 'self') return { status: 'skipped' };

  const runs = await settleSelfRuns();
  const checkedAt = await readSetting(SELF_CHECKED_KEY);
  if (checkedAt && Date.now() - Date.parse(checkedAt) < AUTO_CHECK_EVERY_MS) return { status: 'idle' };
  // Case décochée : rien n'est noté, la première recherche suit de peu le moment où on la coche.
  if (!(await getAutoUpdate())) return { status: 'idle' };
  await writeSetting(SELF_CHECKED_KEY, new Date().toISOString());
  let manifest: ReleaseManifest;
  try {
    manifest = await fetchManifest(fetch);
  } catch (error) {
    throw new Error(selfUpdateMessage(error), { cause: error });
  }
  if (selfHostedUpdatePolicy(installedVersion(), manifest.version, true) !== 'automatic') return { status: 'idle' };
  // Une version qui a déjà échoué ici n'est pas retentée toute seule : elle attend un clic.
  if (runs.some((run) => run.version === manifest.version && run.conclusion === 'failure')) return { status: 'idle' };

  const version = await runSelfUpdate(await readSetting(PUBLIC_ORIGIN_KEY));
  return { status: 'installed', version };
}

/** Dernière version publiée : auprès du service de la flotte, sinon dans le manifeste signé. */
export async function fetchLatestRelease(): Promise<LatestRelease> {
  if (updateMode() === 'fleet') return callUpdater<LatestRelease>('/latest');

  let manifest: ReleaseManifest;
  try {
    manifest = await latestManifest();
  } catch (error) {
    throw new Error(selfUpdateMessage(error), { cause: error });
  }
  return {
    version: manifest.version,
    name: `v${manifest.version}`,
    notes: manifest.notes,
    publishedAt: manifest.publishedAt,
    url: releaseUrl(manifest.version),
    highlights: manifest.highlights
  };
}

/**
 * Demande l'installation de `version` sur cette instance. Hors flotte, c'est toujours la dernière
 * version du manifeste signé qui est installée ; `origin` sert au contrôle après déploiement.
 */
export async function requestUpdate(version: string, origin: string): Promise<void> {
  if (updateMode() !== 'fleet') {
    await runSelfUpdate(origin);
    return;
  }

  const site = instanceSlug();
  if (!site) throw new Error(m.upd_err_no_slug());

  await callUpdater('/update', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ site, version })
  });
}

/** Dernières mises à jour lancées pour cette instance, plus récentes d'abord. */
export async function listUpdateRuns(): Promise<UpdateRun[]> {
  if (updateMode() !== 'fleet') return settleSelfRuns();

  const site = instanceSlug();
  if (!site) return [];
  const { runs } = await callUpdater<{ runs: UpdateRun[] }>(
    `/runs?site=${encodeURIComponent(site)}`
  );
  return runs;
}
