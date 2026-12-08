import { describe, expect, it } from 'vitest';
import {
  isSessionIdleExpired,
  parseActivityTimestamp,
  resolveLastActivity,
  SESSION_IDLE_TIMEOUT_HOURS,
  SESSION_IDLE_TIMEOUT_MS,
  SESSION_IDLE_TIMEOUT_SECONDS,
  SESSION_KEEPALIVE_INTERVAL_MS,
  SESSION_REFRESH_INTERVAL_SECONDS,
  shouldRefreshSession,
  TRUST_DEVICE_DAYS,
  TRUST_DEVICE_MAX_AGE_SECONDS
} from './session-timeout.js';

describe('session-timeout', () => {
  it('uses a 2-hour idle window with a 10-minute server refresh threshold', () => {
    expect(SESSION_IDLE_TIMEOUT_HOURS).toBe(2);
    expect(SESSION_IDLE_TIMEOUT_SECONDS).toBe(7200);
    expect(SESSION_IDLE_TIMEOUT_MS).toBe(7_200_000);
    expect(SESSION_REFRESH_INTERVAL_SECONDS).toBe(600);
    expect(SESSION_KEEPALIVE_INTERVAL_MS).toBeGreaterThan(SESSION_REFRESH_INTERVAL_SECONDS * 1000);
    expect(TRUST_DEVICE_DAYS).toBe(30);
    expect(TRUST_DEVICE_MAX_AGE_SECONDS).toBe(30 * 24 * 60 * 60);
  });

  it('parses valid positive numeric timestamps and rejects invalid inputs', () => {
    expect(parseActivityTimestamp('1700000000000')).toBe(1_700_000_000_000);
    expect(parseActivityTimestamp(null)).toBeNull();
    expect(parseActivityTimestamp('')).toBeNull();
    expect(parseActivityTimestamp('0')).toBeNull();
    expect(parseActivityTimestamp('-5')).toBeNull();
    expect(parseActivityTimestamp('not-a-number')).toBeNull();
  });

  it('resolves the freshest timestamp across tab, storage, and session floor', () => {
    expect(resolveLastActivity(1000, 1500, 1200)).toBe(1500);
    expect(resolveLastActivity(1000, 500, 2000)).toBe(2000);
    expect(resolveLastActivity(3000, null, null)).toBe(3000);
  });

  it('expires exactly once the inactivity window elapses', () => {
    const start = 1_700_000_000_000;
    expect(isSessionIdleExpired(start, start + SESSION_IDLE_TIMEOUT_MS - 1)).toBe(false);
    expect(isSessionIdleExpired(start, start + SESSION_IDLE_TIMEOUT_MS)).toBe(true);
    expect(isSessionIdleExpired(start, start + SESSION_IDLE_TIMEOUT_MS + 60_000)).toBe(true);
  });

  it('only requests a keepalive refresh when there was recent activity and cadence elapsed', () => {
    const lastRefresh = 1_000_000;
    // No activity since last refresh: never extend silently.
    expect(shouldRefreshSession(lastRefresh, lastRefresh, lastRefresh + SESSION_KEEPALIVE_INTERVAL_MS + 1000)).toBe(
      false
    );
    // Activity occurred, but interval has not elapsed yet.
    expect(
      shouldRefreshSession(lastRefresh + 5000, lastRefresh, lastRefresh + SESSION_KEEPALIVE_INTERVAL_MS - 1)
    ).toBe(false);
    // Activity occurred and interval elapsed: refresh session.
    expect(
      shouldRefreshSession(lastRefresh + 5000, lastRefresh, lastRefresh + SESSION_KEEPALIVE_INTERVAL_MS)
    ).toBe(true);
  });
});
