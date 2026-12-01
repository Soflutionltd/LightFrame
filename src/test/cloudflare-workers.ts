/**
 * Remplace `cloudflare:workers` sous Vitest, hors runtime Workers.
 * Chaque test renseigne lui-même les liaisons dont il a besoin dans `env`.
 */
export const env: Cloudflare.Env = {};

export function waitUntil(promise: Promise<unknown>): void {
	void promise;
}
