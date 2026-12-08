/**
 * LIGHTFRAME — API keys (D1). Plaintext shown once; only SHA-256 hash stored.
 */

import { env } from 'cloudflare:workers';
import type { D1Like } from '#lib/db/d1-adapter.js';
import { APP_EVENTS_SCOPE } from '#lib/types/appstats.js';

export interface ApiKeyRecord {
  id: string;
  user_id: string;
  site_id: string | null;
  name: string;
  key_prefix: string;
  scopes: string[];
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface ApiKeyAuth {
  key: ApiKeyRecord;
  userId: string;
  siteId: string | null;
  scopes: string[];
}

const nowIso = () => new Date().toISOString();

export async function hashApiKey(plain: string): Promise<string> {
  const data = new TextEncoder().encode(plain);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function generateApiKeyPlain(): { plain: string; prefix: string } {
  const body = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
  const plain = `lf_${body}`;
  return { plain, prefix: plain.slice(0, 10) };
}

function parseScopes(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.map(String) : ['*'];
  } catch {
    return ['*'];
  }
}

function rowToRecord(row: Record<string, unknown>): ApiKeyRecord {
  return {
    id: row.id as string,
    user_id: row.user_id as string,
    site_id: (row.site_id as string) ?? null,
    name: row.name as string,
    key_prefix: row.key_prefix as string,
    scopes: parseScopes((row.scopes as string) || '["*"]'),
    last_used_at: (row.last_used_at as string) ?? null,
    revoked_at: (row.revoked_at as string) ?? null,
    created_at: row.created_at as string
  };
}

const SCOPE_NAMESPACES = ['sites', 'pages', 'posts', 'menus', 'media', 'collections'] as const;

export { APP_EVENTS_SCOPE };

/** Clé d'envoi : ce droit et lui seul (ni `*`, ni un droit de l'API v1 à côté). */
export function isAppEventsKey(scopes: readonly string[]): boolean {
  return scopes.length === 1 && scopes[0] === APP_EVENTS_SCOPE;
}

/** Droits qu'une clé peut porter : `*`, `<ns>:*`, `<ns>:read`, `<ns>:write`, ou celui d'une clé d'envoi. */
export function isKnownScope(scope: string): boolean {
  if (scope === '*' || scope === APP_EVENTS_SCOPE) return true;
  const [ns, action, ...rest] = scope.split(':');
  return (
    rest.length === 0 &&
    (SCOPE_NAMESPACES as readonly string[]).includes(ns) &&
    ['*', 'read', 'write'].includes(action ?? '')
  );
}

export function hasScope(scopes: string[], required: string): boolean {
  if (scopes.includes('*')) return true;
  if (scopes.includes(required)) return true;
  const [ns] = required.split(':');
  return scopes.includes(`${ns}:*`);
}

export async function createApiKey(
  d1: D1Like,
  input: { userId: string; name: string; siteId?: string | null; scopes?: string[] }
): Promise<{ record: ApiKeyRecord; plain: string }> {
  const id = crypto.randomUUID();
  const { plain, prefix } = generateApiKeyPlain();
  const keyHash = await hashApiKey(plain);
  const scopes = input.scopes?.length ? input.scopes : ['*'];
  const ts = nowIso();

  await d1
    .prepare(
      `INSERT INTO api_keys (id, user_id, site_id, name, key_prefix, key_hash, scopes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      input.userId,
      input.siteId ?? null,
      input.name,
      prefix,
      keyHash,
      JSON.stringify(scopes),
      ts
    )
    .run();

  return {
    plain,
    record: {
      id,
      user_id: input.userId,
      site_id: input.siteId ?? null,
      name: input.name,
      key_prefix: prefix,
      scopes,
      last_used_at: null,
      revoked_at: null,
      created_at: ts
    }
  };
}

export async function listApiKeys(d1: D1Like, userId: string): Promise<ApiKeyRecord[]> {
  const { results } = await d1
    .prepare(
      `SELECT id, user_id, site_id, name, key_prefix, scopes, last_used_at, revoked_at, created_at
       FROM api_keys WHERE user_id = ? ORDER BY created_at DESC`
    )
    .bind(userId)
    .all<Record<string, unknown>>();
  return (results || []).map(rowToRecord);
}

export async function revokeApiKey(d1: D1Like, userId: string, keyId: string): Promise<boolean> {
  const row = await d1
    .prepare('SELECT id FROM api_keys WHERE id = ? AND user_id = ? AND revoked_at IS NULL')
    .bind(keyId, userId)
    .first();
  if (!row) return false;
  await d1
    .prepare('UPDATE api_keys SET revoked_at = ? WHERE id = ?')
    .bind(nowIso(), keyId)
    .run();
  return true;
}

export async function authenticateBearer(
  d1: D1Like,
  authorization: string | null
): Promise<ApiKeyAuth | null> {
  if (!authorization?.startsWith('Bearer ')) return null;
  const plain = authorization.slice('Bearer '.length).trim();
  if (!plain.startsWith('lf_')) return null;

  const keyHash = await hashApiKey(plain);
  const row = await d1
    .prepare(
      `SELECT id, user_id, site_id, name, key_prefix, scopes, last_used_at, revoked_at, created_at
       FROM api_keys WHERE key_hash = ? AND revoked_at IS NULL`
    )
    .bind(keyHash)
    .first<Record<string, unknown>>();
  if (!row) return null;

  const record = rowToRecord(row);
  await d1
    .prepare('UPDATE api_keys SET last_used_at = ? WHERE id = ?')
    .bind(nowIso(), record.id)
    .run();

  return {
    key: record,
    userId: record.user_id,
    siteId: record.site_id,
    scopes: record.scopes
  };
}

/** Resolve D1 binding for API key tables (same as content/auth mono-base). */
export function resolveKeysDb(): D1Like | null {
  return env.CONTENT_DB || env.AUTH_DB || null;
}
