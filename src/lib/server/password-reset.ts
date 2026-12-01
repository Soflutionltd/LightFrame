/**
 * LIGHTFRAME — Mot de passe oublié : règles côté serveur.
 *
 * Better Auth crée le jeton (usage unique) et change le mot de passe ; ici on valide
 * l'adresse, on fabrique le lien direct vers notre page et on limite le nombre d'envois
 * par compte (pas d'inondation de la boîte de réception).
 */

import type { D1Like } from '#lib/db/d1-adapter.js';

/** Durée de validité du lien envoyé. */
export const RESET_LINK_TTL_SECONDS = 30 * 60;

const THROTTLE_WINDOW_MS = 15 * 60 * 1000;
const THROTTLE_MAX_LINKS = 3;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && EMAIL_PATTERN.test(email) ? email : null;
}

/**
 * Lien de l'e-mail : la page /reset-password avec le jeton.
 * L'adresse de retour (`redirectTo` de la demande) arrive dans le paramètre `callbackURL`
 * de l'URL que fournit Better Auth.
 */
export function resetLink(betterAuthUrl: string, token: string): string {
  const callback = new URL(betterAuthUrl, 'http://placeholder.invalid').searchParams.get('callbackURL');
  if (!callback || !/^https?:\/\//.test(callback)) {
    throw new Error('Lien de réinitialisation impossible : adresse de retour absolue manquante.');
  }
  const link = new URL(callback);
  link.searchParams.set('token', token);
  return link.toString();
}

/** Vrai si ce compte a déjà reçu trop de liens récemment. */
export async function resetRequestsExceeded(db: D1Like, email: string, now = Date.now()): Promise<boolean> {
  const since = new Date(now - THROTTLE_WINDOW_MS).toISOString();
  const row = await db
    .prepare(
      `SELECT count(*) AS links FROM verification v JOIN user u ON u.id = v.value
       WHERE lower(u.email) = ? AND v.identifier LIKE 'reset-password:%' AND v.createdAt > ?`
    )
    .bind(email, since)
    .first<{ links: number }>();
  return (row?.links ?? 0) >= THROTTLE_MAX_LINKS;
}

/**
 * Adresse du compte visé par un jeton encore valable, sinon null (jeton inconnu, expiré ou
 * déjà utilisé : Better Auth le supprime une fois consommé).
 */
export async function resetTokenEmail(db: D1Like, token: string, now = Date.now()): Promise<string | null> {
  if (!/^[A-Za-z0-9]{16,64}$/.test(token)) return null;
  const row = await db
    .prepare(
      `SELECT v.expiresAt, u.email FROM verification v JOIN user u ON u.id = v.value
       WHERE v.identifier = ?`
    )
    .bind(`reset-password:${token}`)
    .first<{ expiresAt: string; email: string }>();
  return row && new Date(row.expiresAt).getTime() > now ? row.email : null;
}
