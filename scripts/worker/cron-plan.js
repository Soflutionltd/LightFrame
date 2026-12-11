/**
 * LIGHTFRAME — Tasks of one pass of the Worker's `scheduled` trigger (every minute).
 *
 * Each task runs through the SvelteKit server (hooks, routing, its internal route), which costs CPU
 * time on every pass. Most passes have nothing to do: this module checks the database directly,
 * with one small query per task, and keeps only the tasks that have work waiting.
 *
 * Copied next to `_worker.js` by scripts/postbuild.mjs (`_cron-plan.js`). Plain JavaScript, no
 * import: the Worker wrapper loads it as is.
 */

/** Window of one pass: a post published within it is announced to IndexNow (see TICK_MS in cms/schedule.ts). */
export const TICK_MS = 60_000;

/** Speed queue checks keep a 5-minute cadence even when the Worker wakes every minute. */
const SPEED_CADENCE_MINUTES = 5;

/** Hourly tasks run once per hour on the :15 pass. */
const HOURLY_MINUTE = 15;

/** @typedef {[name: string, path: string]} CronTask */

/** @type {CronTask} */ const PUBLISH = ['Publications programmées', 'publish-cron'];
/** @type {CronTask} */ const SPEED = ['Analyses de vitesse', 'speed-cron'];
/** @type {CronTask} */ const UPDATE = ['Mises à jour', 'update-cron'];
/** @type {CronTask} */ const HUB = ['Synchro Hub', 'hub-cron'];
/** @type {CronTask[]} */
const HOURLY = [
  ['Contrôle de sécurité', 'security-cron'],
  ['Sauvegardes', 'backup-cron'],
  ['Traductions', 'translation-cron']
];

/** @param {unknown} value */
function isSet(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Same rule as updateMode() === 'self' in src/lib/server/updates.ts: outside the fleet, with a
 * Cloudflare token in env to install a version. Instances configured via D1 (`cf_update_credentials`)
 * are also detected on the hourly pass in `dueTasks()`.
 * @param {Record<string, unknown>} env
 */
export function selfUpdates(env) {
  return !isSet(env.INSTANCE_SLUG) && isSet(env.CF_UPDATE_TOKEN) && isSet(env.CF_ACCOUNT_ID) && isSet(env.WORKER_NAME);
}

/**
 * True when the query returns a row. A failed query (table not migrated yet, database unreachable)
 * counts as work waiting: the task then runs and reports its own error, as before this check.
 * @param {{ prepare: (sql: string) => { bind: (...values: unknown[]) => { first: () => Promise<unknown> } } }} db
 * @param {string} sql
 * @param {unknown[]} values
 */
async function hasRow(db, sql, values) {
  try {
    return (await db.prepare(sql).bind(...values).first()) !== null;
  } catch {
    return true;
  }
}

/**
 * Tasks to run on the pass planned at `scheduledTime` (milliseconds).
 * @param {Record<string, unknown>} env Worker bindings.
 * @param {number} scheduledTime
 * @returns {Promise<CronTask[]>}
 */
export async function dueTasks(env, scheduledTime) {
  const minute = new Date(scheduledTime).getUTCMinutes();
  const hourly = minute === HOURLY_MINUTE;
  const speedTick = minute % SPEED_CADENCE_MINUTES === 0;
  /** @type {CronTask[]} */
  const tasks = [];
  // Same database as getServerD1() in src/lib/db/server.ts.
  const db = /** @type {Parameters<typeof hasRow>[0] | undefined} */ (env.CONTENT_DB || env.AUTH_DB);

  if (db) {
    const now = new Date(scheduledTime).toISOString();
    const windowStart = new Date(scheduledTime - TICK_MS).toISOString();
    // Pages whose time has come, and posts that went online during this pass (IndexNow notice).
    const publishDue = await hasRow(
      db,
      `SELECT 1 FROM pages WHERE publish_at IS NOT NULL AND publish_at <= ?1
       UNION ALL SELECT 1 FROM posts WHERE status = 'published' AND published_at > ?2 AND published_at <= ?1
       LIMIT 1`,
      [now, windowStart]
    );
    if (publishDue) tasks.push(PUBLISH);
    if (speedTick && isSet(env.PAGESPEED_API_KEY) && (await hasRow(db, 'SELECT 1 FROM speed_queue LIMIT 1', []))) tasks.push(SPEED);
  }

  // A self-hosted instance looks for a version once an hour at most: the hourly pass is enough.
  if (hourly && !isSet(env.INSTANCE_SLUG)) {
    const hasSelfToken =
      selfUpdates(env) ||
      (db !== undefined &&
        (await hasRow(db, 'SELECT 1 FROM instance_settings WHERE key = ?1 LIMIT 1', ['cf_update_credentials'])));
    if (hasSelfToken) tasks.push(UPDATE);
  }
  if (hourly && db !== undefined) {
    const hasHubLinks = await hasRow(
      db,
      'SELECT 1 FROM hub_links WHERE revoked_at IS NULL AND hub_origin IS NOT NULL LIMIT 1',
      []
    );
    if (hasHubLinks) tasks.push(HUB);
  }
  if (hourly) tasks.push(...HOURLY);
  return tasks;
}
