/**
 * LIGHTFRAME - Session idle timeout configuration and helpers.
 * Shared between Better Auth server config (rolling expiration) and admin client idle guard.
 */

export const SESSION_IDLE_TIMEOUT_HOURS = 2;
export const SESSION_IDLE_TIMEOUT_SECONDS = SESSION_IDLE_TIMEOUT_HOURS * 60 * 60;
export const SESSION_IDLE_TIMEOUT_MS = SESSION_IDLE_TIMEOUT_SECONDS * 1000;

/**
 * Better Auth `updateAge`: refresh the session expiry at most once every 10 minutes of activity
 * so active admin usage keeps extending the 2-hour sliding window without writing on every request.
 */
export const SESSION_REFRESH_INTERVAL_SECONDS = 10 * 60;

/** Duration of the optional 2FA "remember this device" cookie when the user opts in. */
export const TRUST_DEVICE_DAYS = 30;
export const TRUST_DEVICE_MAX_AGE_SECONDS = TRUST_DEVICE_DAYS * 24 * 60 * 60;

/** Client-side keepalive cadence while actively interacting inside an SPA screen (e.g. editor). */
export const SESSION_KEEPALIVE_INTERVAL_MS = 15 * 60 * 1000;

/** Client-side idle check cadence. */
export const SESSION_IDLE_CHECK_INTERVAL_MS = 30 * 1000;

/** Minimum interval between activity timestamp writes to localStorage. */
export const SESSION_ACTIVITY_THROTTLE_MS = 10 * 1000;

export const SESSION_IDLE_STORAGE_KEY = 'lf:last-activity-at';

export function parseActivityTimestamp(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Picks the most recent activity timestamp across the current tab, other tabs (localStorage),
 * and an optional session creation/update floor (prevents stale timestamps from a prior login).
 */
export function resolveLastActivity(
  localTimestamp: number,
  storedTimestamp: number | null,
  sessionFloorTimestamp?: number | null
): number {
  let freshest = localTimestamp;
  if (storedTimestamp !== null && storedTimestamp > freshest) {
    freshest = storedTimestamp;
  }
  if (sessionFloorTimestamp != null && Number.isFinite(sessionFloorTimestamp) && sessionFloorTimestamp > freshest) {
    freshest = sessionFloorTimestamp;
  }
  return freshest;
}

export function isSessionIdleExpired(
  lastActivityMs: number,
  nowMs: number,
  timeoutMs: number = SESSION_IDLE_TIMEOUT_MS
): boolean {
  return nowMs - lastActivityMs >= timeoutMs;
}

export function shouldRefreshSession(
  lastActivityMs: number,
  lastRefreshMs: number,
  nowMs: number,
  intervalMs: number = SESSION_KEEPALIVE_INTERVAL_MS
): boolean {
  return lastActivityMs > lastRefreshMs && nowMs - lastRefreshMs >= intervalMs;
}

export function readBrowserActivity(): number | null {
  if (typeof window === 'undefined') return null;
  try {
    return parseActivityTimestamp(window.localStorage.getItem(SESSION_IDLE_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function recordBrowserActivity(nowMs: number = Date.now()): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SESSION_IDLE_STORAGE_KEY, String(nowMs));
  } catch {
    // Private browsing or quota errors must never break navigation.
  }
}

export function clearBrowserActivity(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SESSION_IDLE_STORAGE_KEY);
  } catch {
    // Ignore storage errors during sign-out.
  }
}
