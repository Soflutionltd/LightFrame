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
import { locales } from '#lib/i18n.js';
import { m } from '#lib/paraglide/messages.js';
import { RELEASES_REPO } from '#lib/release/manifest.js';
import type { ReleaseManifest } from '#lib/release/manifest.js';
import { localizeNotes, parseReleaseNotes } from '#lib/release-notes/index.js';
import { selfHostedUpdatePolicy, updateKind } from '#lib/utils/semver.js';
import { buildReleaseArchiveLinks, type AdminUpdateSummary } from '#lib/utils/manual-update.js';
import { decryptSecret, encryptSecret } from '#lib/server/backup/secret.js';
import { workerBindings, type CloudflareTarget, type Fetcher as CloudflareFetcher } from './self-update/cloudflare.js';
import { fetchManifest, installLatest, SelfUpdateError } from './self-update/engine.js';
import {
	enqueueRelayUpdate,
	fetchRelayJobStatus,
	isRolloutWindowOpen,
	resolveUpdateRelayUrl
} from './self-update/relay-client.js';
import { checkpointAllSites } from '#lib/server/backup/before-change.js';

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
/** Jeton Cloudflare (et compte/Worker si absents de l'environnement), chiffré en AES-GCM. */
const SELF_CREDENTIALS_KEY = 'cf_update_credentials';
const SELF_CREDENTIALS_PURPOSE = 'cf-update-token';
const ACCOUNT_ID_PATTERN = /^[a-f0-9]{32}$/;
const WORKER_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,62}$/;
const MANIFEST_CACHE_MS = 5 * 60 * 1000;
/** Un peu moins d'une heure : le passage horaire du déclencheur (:15) arrive à quelques secondes près. */
const AUTO_CHECK_EVERY_MS = 55 * 60 * 1000;
/** Au-delà, une mise à jour restée « en cours » est tenue pour interrompue. */
const RUN_TIMEOUT_MS = 20 * 60 * 1000;
const RUNS_KEPT = 5;

interface StoredSelfCredentials {
  token: string;
  accountId?: string;
  workerName?: string;
}

export interface SelfUpdateConfigStatus {
  source: 'env' | 'stored' | 'none';
  hasEnvAccountId: boolean;
  hasEnvWorkerName: boolean;
  accountId: string;
  workerName: string;
}

interface SelfRun extends UpdateRun {
  version: string;
  relayJobId?: string;
  relayJobToken?: string;
}

let manifestCache: { value: ReleaseManifest; at: number } | null = null;
let fleetReleaseCache: { value: LatestRelease; at: number } | null = null;

function envString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** Version de LightFrame qui tourne sur cette instance. */
export function installedVersion(): string {
  return __LF_VERSION__;
}

/** Date et heure ISO UTC de compilation de ce build, ou null si indisponible. */
export function installedBuildDate(): string | null {
  if (typeof __LF_BUILD_TIME__ !== 'string' || !__LF_BUILD_TIME__.trim()) return null;
  return Number.isNaN(Date.parse(__LF_BUILD_TIME__)) ? null : __LF_BUILD_TIME__;
}

/**
 * Calcule la date d'installation de la version active en prenant la plus récente entre
 * l'horodatage de compilation du build et la dernière installation réussie de cette version
 * enregistrée par l'auto-mise à jour.
 */
export function resolveInstalledAt(
  buildTime: string | null,
  runs: ReadonlyArray<{ version?: string; status: string; conclusion: string | null; createdAt: string }>,
  version: string
): string | null {
  let latestIso: string | null = null;
  let latestMs = -Infinity;

  const consider = (iso: string | null | undefined) => {
    if (!iso) return;
    const parsed = Date.parse(iso);
    if (Number.isNaN(parsed) || parsed <= latestMs) return;
    latestMs = parsed;
    latestIso = iso;
  };

  consider(buildTime);
  for (const run of runs) {
    if (run.version !== version) continue;
    if (run.status === 'completed' && run.conclusion !== 'success') continue;
    consider(run.createdAt);
  }
  return latestIso;
}

/** Date ISO UTC à laquelle la version active a été installée sur cette instance. */
export async function installedAt(): Promise<string | null> {
  const buildTime = installedBuildDate();
  const raw = await readSettingOptional(SELF_RUNS_KEY).catch(() => null);
  if (!raw) return buildTime;
  try {
    const parsed = JSON.parse(raw) as unknown;
    const runs = Array.isArray(parsed) ? (parsed as SelfRun[]) : [];
    return resolveInstalledAt(buildTime, runs, installedVersion());
  } catch {
    return buildTime;
  }
}

/** Nom de l'instance dans la flotte, `null` hors flotte (auto-hébergement). */
export function instanceSlug(): string | null {
  const slug = env.INSTANCE_SLUG;
  return typeof slug === 'string' && slug.length > 0 ? slug : null;
}

/** Compte Cloudflare et Worker issus uniquement des variables d'environnement. */
function selfTarget(): CloudflareTarget | null {
  const token = envString(env.CF_UPDATE_TOKEN);
  const accountId = envString(env.CF_ACCOUNT_ID);
  const workerName = envString(env.WORKER_NAME);
  if (!token || !accountId || !workerName) return null;
  return { token, accountId, workerName };
}

/** Mode de mise à jour dérivé de l'environnement seul (synchrone). */
export function updateMode(): UpdateMode {
  if (instanceSlug() !== null) return 'fleet';
  return selfTarget() ? 'self' : 'manual';
}

async function readSettingOptional(key: string): Promise<string | null> {
  const db = getServerD1();
  if (!db) return null;
  const row = await db.prepare('SELECT value FROM instance_settings WHERE key = ?').bind(key).first<{ value: string }>();
  return row?.value ?? null;
}

async function deleteSetting(key: string): Promise<void> {
  const db = getServerD1();
  if (!db) throw new Error(m.upd_err_db_write());
  await db.prepare('DELETE FROM instance_settings WHERE key = ?').bind(key).run();
}

async function readStoredCredentials(): Promise<StoredSelfCredentials | null> {
  const encrypted = await readSettingOptional(SELF_CREDENTIALS_KEY);
  if (!encrypted) return null;
  const secret = envString(env.BETTER_AUTH_SECRET);
  if (secret.length < 32) return null;
  try {
    const parsed = JSON.parse(await decryptSecret(encrypted, secret, SELF_CREDENTIALS_PURPOSE)) as Partial<StoredSelfCredentials>;
    if (typeof parsed.token !== 'string' || !parsed.token.trim()) return null;
    return {
      token: parsed.token.trim(),
      accountId: typeof parsed.accountId === 'string' && parsed.accountId.trim() ? parsed.accountId.trim() : undefined,
      workerName: typeof parsed.workerName === 'string' && parsed.workerName.trim() ? parsed.workerName.trim() : undefined
    };
  } catch {
    return null;
  }
}

/** Compte Cloudflare et Worker résolus depuis les secrets Worker (prioritaires) ou la base chiffrée. */
async function resolveSelfTarget(): Promise<CloudflareTarget | null> {
  const fromEnv = selfTarget();
  if (fromEnv) return fromEnv;

  const stored = await readStoredCredentials();
  const token = envString(env.CF_UPDATE_TOKEN) || stored?.token || '';
  const accountId = envString(env.CF_ACCOUNT_ID) || stored?.accountId || '';
  const workerName = envString(env.WORKER_NAME) || stored?.workerName || '';
  if (!token || !accountId || !workerName) return null;
  return { token, accountId, workerName };
}

/** Mode de mise à jour complet (prend en compte un jeton Cloudflare chiffré en base D1). */
export async function resolveUpdateMode(): Promise<UpdateMode> {
  if (instanceSlug() !== null) return 'fleet';
  return (await resolveSelfTarget()) ? 'self' : 'manual';
}

/** État non secret de la configuration d'auto-mise à jour (pour l'écran /extensions). */
export async function getSelfUpdateConfigStatus(): Promise<SelfUpdateConfigStatus> {
  const envToken = envString(env.CF_UPDATE_TOKEN);
  const envAccountId = envString(env.CF_ACCOUNT_ID);
  const envWorkerName = envString(env.WORKER_NAME);
  if (envToken && envAccountId && envWorkerName) {
    return {
      source: 'env',
      hasEnvAccountId: true,
      hasEnvWorkerName: true,
      accountId: envAccountId,
      workerName: envWorkerName
    };
  }

  const stored = await readStoredCredentials();
  const accountId = envAccountId || stored?.accountId || '';
  const workerName = envWorkerName || stored?.workerName || '';
  const source: SelfUpdateConfigStatus['source'] =
    envToken && accountId && workerName ? 'env' : stored?.token && accountId && workerName ? 'stored' : 'none';

  return {
    source,
    hasEnvAccountId: Boolean(envAccountId),
    hasEnvWorkerName: Boolean(envWorkerName),
    accountId,
    workerName
  };
}

export interface ManualUpdateCredentialsInput {
  token: string;
  accountId?: string;
  workerName?: string;
  /** Si vrai, le jeton est enregistré chiffré en base pour les futures mises à jour manuelles. */
  remember?: boolean;
}

/** Erreur de validation ou de vérification d'un jeton Cloudflare saisi par l'administrateur (HTTP 400). */
export class ManualUpdateValidationError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ManualUpdateValidationError';
  }
}

interface VerifiedSelfCredentials {
  target: CloudflareTarget;
  envAccountId: string;
  envWorkerName: string;
}

/** Valide les champs et vérifie le jeton auprès de l'API Cloudflare sans rien écrire en base. */
export async function verifySelfUpdateCredentials(
  input: { token: string; accountId?: string; workerName?: string },
  fetcher: CloudflareFetcher = fetch
): Promise<VerifiedSelfCredentials> {
  const token = input.token.trim();
  if (!token) throw new ManualUpdateValidationError(m.upd_err_token_required());

  const envAccountId = envString(env.CF_ACCOUNT_ID);
  const envWorkerName = envString(env.WORKER_NAME);
  const accountId = (envAccountId || input.accountId?.trim() || '').toLowerCase();
  const workerName = envWorkerName || input.workerName?.trim() || '';

  if (!ACCOUNT_ID_PATTERN.test(accountId)) throw new ManualUpdateValidationError(m.upd_err_account_id_invalid());
  if (!WORKER_NAME_PATTERN.test(workerName)) throw new ManualUpdateValidationError(m.upd_err_worker_name_invalid());

  const target: CloudflareTarget = { token, accountId, workerName };
  try {
    await workerBindings(target, fetcher);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new ManualUpdateValidationError(m.upd_err_token_verify({ detail }), { cause: error });
  }

  return { target, envAccountId, envWorkerName };
}

async function persistVerifiedSelfCredentials(verified: VerifiedSelfCredentials): Promise<void> {
  const secret = envString(env.BETTER_AUTH_SECRET);
  if (secret.length < 32) throw new ManualUpdateValidationError(m.upd_err_no_secret());

  const payload: StoredSelfCredentials = { token: verified.target.token };
  if (!verified.envAccountId) payload.accountId = verified.target.accountId;
  if (!verified.envWorkerName) payload.workerName = verified.target.workerName;

  const encrypted = await encryptSecret(JSON.stringify(payload), secret, SELF_CREDENTIALS_PURPOSE);
  await writeSetting(SELF_CREDENTIALS_KEY, encrypted);
}

/** Vérifie le jeton auprès de l'API Cloudflare puis l'enregistre chiffré en base D1. */
export async function saveSelfUpdateCredentials(
  input: { token: string; accountId?: string; workerName?: string },
  fetcher: CloudflareFetcher = fetch
): Promise<void> {
  const secret = envString(env.BETTER_AUTH_SECRET);
  if (secret.length < 32) throw new ManualUpdateValidationError(m.upd_err_no_secret());

  const verified = await verifySelfUpdateCredentials(input, fetcher);
  await persistVerifiedSelfCredentials(verified);
}

/** Retire le jeton Cloudflare stocké en base et désactive l'auto-mise à jour si aucun secret env ne prend le relais. */
export async function clearSelfUpdateCredentials(): Promise<void> {
  await deleteSetting(SELF_CREDENTIALS_KEY);
  if (!selfTarget()) {
    await setAutoUpdate(false);
  }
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

export function hasUpdater(): boolean {
  return Boolean(env.UPDATER);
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
 * visée (c'est alors la nouvelle version qui le constate), sinon interrogées auprès du relais
 * (si déléguées), ou échouées après le délai.
 */
async function settleSelfRuns(): Promise<SelfRun[]> {
  const runs = await readSelfRuns();
  const relayUrl = resolveUpdateRelayUrl((env as Record<string, unknown>).UPDATE_RELAY_URL);
  let changed = false;
  for (const run of runs) {
    if (run.status === 'completed') continue;
    if (run.version === installedVersion()) {
      run.status = 'completed';
      run.conclusion = 'success';
      delete run.relayJobToken;
      changed = true;
    } else if (relayUrl && run.relayJobId && run.relayJobToken) {
      const remote = await fetchRelayJobStatus(relayUrl, run.relayJobId, run.relayJobToken, fetch);
      if (remote && remote.status === 'completed') {
        run.status = 'completed';
        run.conclusion = remote.conclusion ?? 'failure';
        if (remote.detail) run.detail = remote.detail;
        delete run.relayJobToken;
        changed = true;
      } else if (Date.now() - Date.parse(run.createdAt) > RUN_TIMEOUT_MS) {
        run.status = 'completed';
        run.conclusion = 'failure';
        delete run.relayJobToken;
        changed = true;
      }
    } else if (Date.now() - Date.parse(run.createdAt) > RUN_TIMEOUT_MS) {
      run.status = 'completed';
      run.conclusion = 'failure';
      delete run.relayJobToken;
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
async function runSelfUpdate(origin: string | null, targetOverride?: CloudflareTarget): Promise<string> {
  const target = targetOverride ?? (await resolveSelfTarget());
  if (!target) throw new Error(m.upd_err_no_token());
  if (!(await acquireSelfLock())) throw new Error(m.upd_err_busy());

  try {
    const runs = await settleSelfRuns();
    if (runs.some((run) => run.status !== 'completed')) throw new Error(m.upd_err_busy());
    // Manuelle ou automatique, une mise à jour laisse d'abord un point de restauration à chaque site.
    await checkpointAllSites('update', null);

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

    const relayUrl = resolveUpdateRelayUrl((env as Record<string, unknown>).UPDATE_RELAY_URL);
    try {
      if (relayUrl) {
        const enqueued = await enqueueRelayUpdate(
          relayUrl,
          {
            target,
            installed: installedVersion(),
            appliedMigrations: await appliedMigrations(),
            origin
          },
          fetch
        );
        if (enqueued.status === 'up_to_date') {
          run.status = 'completed';
          run.conclusion = 'success';
          await writeSelfRuns([run, ...runs]);
          return enqueued.version;
        }
        run.relayJobId = enqueued.jobId;
        run.relayJobToken = enqueued.jobToken;
        await writeSelfRuns([run, ...runs]);
        return manifest.version;
      }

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
      delete run.relayJobToken;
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
 * Passage planifié d'une instance auto-hébergée, une fois par heure (scripts/worker/cron-plan.js) :
 * clôt les mises à jour en attente puis, si la case est cochée, installe la version disponible.
 */
export async function runScheduledSelfUpdate(): Promise<{ status: 'skipped' | 'idle' | 'installed'; version?: string }> {
  if ((await resolveUpdateMode()) !== 'self') return { status: 'skipped' };

  const runs = await settleSelfRuns();
  const checkedAt = await readSetting(SELF_CHECKED_KEY);
  if (checkedAt && Date.now() - Date.parse(checkedAt) < AUTO_CHECK_EVERY_MS) return { status: 'idle' };
  // Case décochée : rien n'est noté, la première recherche a lieu au passage horaire qui suit le moment où on la coche.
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

  const target = await resolveSelfTarget();
  const relayUrl = resolveUpdateRelayUrl((env as Record<string, unknown>).UPDATE_RELAY_URL);
  if (relayUrl && target && !isRolloutWindowOpen(manifest.publishedAt, target.accountId, target.workerName)) {
    return { status: 'idle' };
  }

  const version = await runSelfUpdate(await readSetting(PUBLIC_ORIGIN_KEY));
  return { status: 'installed', version };
}

/** Dernière version publiée : auprès du service de la flotte, sinon dans le manifeste signé. */
export async function fetchLatestRelease(): Promise<LatestRelease> {
  if (updateMode() === 'fleet') {
    if (fleetReleaseCache && Date.now() - fleetReleaseCache.at < MANIFEST_CACHE_MS) {
      return fleetReleaseCache.value;
    }
    const value = await callUpdater<LatestRelease>('/latest');
    fleetReleaseCache = { value, at: Date.now() };
    return value;
  }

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

export interface RequestUpdateOptions {
  /** Jeton Cloudflare ponctuel (ou à mémoriser) pour lancer une mise à jour manuelle sans configuration préalable. */
  credentials?: ManualUpdateCredentialsInput;
  /** Fetch injectable pour les tests unitaires. */
  fetcher?: CloudflareFetcher;
}

/**
 * Demande l'installation de `version` sur cette instance. Hors flotte, c'est toujours la dernière
 * version du manifeste signé qui est installée ; `origin` sert au contrôle après déploiement.
 */
export async function requestUpdate(
  version: string,
  origin: string,
  options?: RequestUpdateOptions
): Promise<{ savedToken: boolean }> {
  if (updateMode() !== 'fleet') {
    let targetOverride: CloudflareTarget | undefined;
    let savedToken = false;

    if (options?.credentials) {
      const verified = await verifySelfUpdateCredentials(options.credentials, options.fetcher ?? fetch);
      targetOverride = verified.target;
      if (options.credentials.remember) {
        await persistVerifiedSelfCredentials(verified);
        savedToken = true;
      }
    }

    await runSelfUpdate(origin, targetOverride);
    return { savedToken };
  }

  const site = instanceSlug();
  if (!site) throw new Error(m.upd_err_no_slug());

  await checkpointAllSites('update', null);
  await callUpdater('/update', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ site, version })
  });
  return { savedToken: false };
}

/** Dernières mises à jour lancées pour cette instance, plus récentes d'abord. */
export async function listUpdateRuns(): Promise<UpdateRun[]> {
  if (updateMode() !== 'fleet') {
    const runs = await settleSelfRuns();
    return runs.map(({ relayJobToken: _token, relayJobId: _id, ...pub }) => pub);
  }

  const site = instanceSlug();
  if (!site) return [];
  const { runs } = await callUpdater<{ runs: UpdateRun[] }>(
    `/runs?site=${encodeURIComponent(site)}`
  );
  return runs;
}

/**
 * Résumé léger des mises à jour pour la barre supérieure et la fenêtre de mise à jour manuelle.
 * Utilise le cache mémoire (5 min) et ne rejette jamais afin de ne bloquer aucun écran d'administration.
 */
export async function loadAdminUpdateSummary(options: {
  canUpdate: boolean;
  writable: boolean;
  locale: (typeof locales)[number];
}): Promise<AdminUpdateSummary | null> {
  if (!options.canUpdate) return null;

  try {
    const installed = installedVersion();
    const inFleet = instanceSlug() !== null;
    const mode = await resolveUpdateMode();
    const autoUpdate = options.writable ? await getAutoUpdate().catch(() => inFleet) : inFleet;
    const selfUpdateConfig = !inFleet && options.writable ? await getSelfUpdateConfigStatus().catch(() => null) : null;

    const [latest, runs] = await Promise.all([
      fetchLatestRelease().catch(() => null),
      options.writable ? listUpdateRuns().catch(() => []) : Promise.resolve([])
    ]);

    const kind = latest ? updateKind(installed, latest.version) : null;
    const activeRun = runs.find((run) => run.status !== 'completed') ?? null;

    if (!latest && !activeRun) return null;

    const parsedNotes = latest ? parseReleaseNotes(latest.highlights, locales) : null;
    const latestNotes = parsedNotes ? localizeNotes(parsedNotes, options.locale) : null;
    const links = latest ? buildReleaseArchiveLinks(latest.version) : null;

    return {
      installed,
      latest: latest && links ? { ...latest, ...links } : null,
      latestNotes,
      kind,
      mode,
      autoUpdate,
      canUpdate: options.canUpdate,
      writable: options.writable,
      selfUpdateConfig,
      activeRun
    };
  } catch {
    return null;
  }
}
