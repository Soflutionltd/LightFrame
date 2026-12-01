/**
 * LIGHTFRAME — Instance Better Auth du Worker, partagée par les hooks et les actions serveur.
 */

import { env } from 'cloudflare:workers';
import { createAuth } from '#lib/auth.js';

type Auth = ReturnType<typeof createAuth>;

/** Une instance par adresse servie (adresse provisoire, domaine relié) : peu nombreuses par isolat. */
const MAX_ORIGINS = 8;
const cachedAuth = new Map<string, Auth>();

/**
 * Instance d'authentification de l'adresse appelée ; null sans base D1 d'authentification.
 * `origin` est l'adresse de la requête en cours (`event.url.origin`) : le serveur d'autorisation
 * OAuth s'annonce sous cette adresse et lui lie les jetons des assistants.
 */
export function getAuth(origin: string): Auth | null {
  const d1 = env.AUTH_DB;
  if (!d1) return null;
  const existing = cachedAuth.get(origin);
  if (existing) return existing;
  // Garde-fou : un nombre d'adresses anormal ne fait pas grossir la mémoire de l'isolat.
  if (cachedAuth.size >= MAX_ORIGINS) {
    const oldest = cachedAuth.keys().next().value;
    if (oldest !== undefined) cachedAuth.delete(oldest);
  }
  const auth = createAuth(d1, env, origin);
  cachedAuth.set(origin, auth);
  return auth;
}
