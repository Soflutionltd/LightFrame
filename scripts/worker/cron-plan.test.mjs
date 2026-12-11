import { describe, expect, it } from 'vitest';
import { dueTasks, selfUpdates, TICK_MS } from './cron-plan.js';

/**
 * Fake D1: `rows` says whether each table has a matching row; `failing` makes its query throw.
 * Records the SQL and values of each query.
 */
function fakeDb({ rows = {}, failing = [] } = {}) {
  const queries = [];
  const tableOf = (sql) =>
    sql.includes('speed_queue')
      ? 'speed_queue'
      : sql.includes('instance_settings')
        ? 'instance_settings'
        : 'publish';
  return {
    queries,
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async first() {
              queries.push({ sql, values });
              const table = tableOf(sql);
              if (failing.includes(table)) throw new Error(`no such table: ${table}`);
              return rows[table] ? { 1: 1 } : null;
            }
          };
        }
      };
    }
  };
}

const QUIET = Date.parse('2026-12-04T10:05:00Z');
const HOURLY = Date.parse('2026-12-04T10:15:00Z');
const HOURLY_PATHS = ['security-cron', 'backup-cron', 'translation-cron'];
const paths = (tasks) => tasks.map(([, path]) => path);

describe('dueTasks', () => {
  it('runs nothing on a quiet pass with nothing waiting', async () => {
    const env = { AUTH_DB: fakeDb(), PAGESPEED_API_KEY: 'key' };
    expect(await dueTasks(env, QUIET)).toEqual([]);
  });

  it('runs the publications when a page or a post is due, with the pass window', async () => {
    const db = fakeDb({ rows: { publish: true } });
    expect(paths(await dueTasks({ AUTH_DB: db }, QUIET))).toEqual(['publish-cron']);
    expect(db.queries[0].values).toEqual([new Date(QUIET).toISOString(), new Date(QUIET - TICK_MS).toISOString()]);
    expect(db.queries[0].sql).toContain('FROM pages WHERE publish_at IS NOT NULL');
    expect(db.queries[0].sql).toContain("FROM posts WHERE status = 'published'");
  });

  it('runs the speed queue only on 5-minute marks with a PageSpeed key and a waiting job', async () => {
    const waiting = { rows: { speed_queue: true } };
    expect(paths(await dueTasks({ AUTH_DB: fakeDb(waiting), PAGESPEED_API_KEY: 'key' }, QUIET))).toEqual(['speed-cron']);
    expect(paths(await dueTasks({ AUTH_DB: fakeDb(waiting), PAGESPEED_API_KEY: 'key' }, Date.parse('2026-12-04T10:06:00Z')))).toEqual([]);
    expect(paths(await dueTasks({ AUTH_DB: fakeDb(waiting), PAGESPEED_API_KEY: ' ' }, QUIET))).toEqual([]);
    expect(paths(await dueTasks({ AUTH_DB: fakeDb(), PAGESPEED_API_KEY: 'key' }, QUIET))).toEqual([]);
  });

  it('prefers CONTENT_DB, like getServerD1()', async () => {
    const content = fakeDb({ rows: { publish: true } });
    const auth = fakeDb();
    expect(paths(await dueTasks({ CONTENT_DB: content, AUTH_DB: auth }, QUIET))).toEqual(['publish-cron']);
    expect(auth.queries).toEqual([]);
  });

  it('runs a task whose check fails, so the task reports its own error', async () => {
    const env = { AUTH_DB: fakeDb({ failing: ['publish', 'speed_queue'] }), PAGESPEED_API_KEY: 'key' };
    expect(paths(await dueTasks(env, QUIET))).toEqual(['publish-cron', 'speed-cron']);
  });

  it('runs the hourly tasks once per hour on :15, even without a database', async () => {
    expect(paths(await dueTasks({}, HOURLY))).toEqual(HOURLY_PATHS);
    expect(paths(await dueTasks({}, Date.parse('2026-12-04T10:15:59Z')))).toEqual(HOURLY_PATHS);
    expect(paths(await dueTasks({}, Date.parse('2026-12-04T10:16:00Z')))).toEqual([]);
  });

  it('adds the self-hosted update check to the hourly pass only', async () => {
    const env = { CF_UPDATE_TOKEN: 't', CF_ACCOUNT_ID: 'a', WORKER_NAME: 'w' };
    expect(paths(await dueTasks(env, HOURLY))).toEqual(['update-cron', ...HOURLY_PATHS]);
    expect(paths(await dueTasks(env, QUIET))).toEqual([]);
  });

  it('adds the self-hosted update check when credentials are stored in D1', async () => {
    const withCreds = { AUTH_DB: fakeDb({ rows: { instance_settings: true } }) };
    expect(paths(await dueTasks(withCreds, HOURLY))).toEqual(['update-cron', ...HOURLY_PATHS]);
    expect(paths(await dueTasks(withCreds, QUIET))).toEqual([]);

    const withoutCreds = { AUTH_DB: fakeDb() };
    expect(paths(await dueTasks(withoutCreds, HOURLY))).toEqual(HOURLY_PATHS);

    const fleetWithCreds = { INSTANCE_SLUG: 'lavillart', AUTH_DB: fakeDb({ rows: { instance_settings: true } }) };
    expect(paths(await dueTasks(fleetWithCreds, HOURLY))).toEqual(HOURLY_PATHS);
  });
});

describe('selfUpdates', () => {
  const token = { CF_UPDATE_TOKEN: 't', CF_ACCOUNT_ID: 'a', WORKER_NAME: 'w' };

  it('is true outside the fleet with a complete Cloudflare target', () => {
    expect(selfUpdates(token)).toBe(true);
  });

  it('is false in the fleet or without a complete target', () => {
    expect(selfUpdates({ ...token, INSTANCE_SLUG: 'lavillart' })).toBe(false);
    expect(selfUpdates({ ...token, CF_UPDATE_TOKEN: '' })).toBe(false);
    expect(selfUpdates({ CF_ACCOUNT_ID: 'a', WORKER_NAME: 'w' })).toBe(false);
  });
});
