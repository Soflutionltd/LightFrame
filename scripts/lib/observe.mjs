/**
 * LIGHTFRAME — Surveillance d'un site juste après une mise à jour.
 *
 * Lit les erreurs du Worker dans les statistiques de Cloudflare (API GraphQL) depuis le déploiement
 * et dit si la version doit être retirée. Sans dépendance : utilisé par deploy-site.mjs.
 */

/** En dessous de ce nombre de requêtes, le taux d'erreur ne veut rien dire. */
export const MIN_REQUESTS = 20;
/** Part d'erreurs au-delà de laquelle la version est retirée. */
export const MAX_ERROR_RATIO = 0.05;

/**
 * Motif de retrait d'une version d'après ses requêtes depuis le déploiement, ou null si tout va bien
 * (ou si le site n'a pas encore reçu assez de visites pour juger).
 * @param {{ requests: number, errors: number }} counts
 */
export function errorVerdict({ requests, errors }, { minRequests = MIN_REQUESTS, maxRatio = MAX_ERROR_RATIO } = {}) {
  if (requests < minRequests) return null;
  const ratio = errors / requests;
  if (ratio <= maxRatio) return null;
  return `${errors} erreurs sur ${requests} requêtes (${Math.round(ratio * 100)} %, seuil ${Math.round(maxRatio * 100)} %)`;
}

// Variables typées comme dans l'exemple officiel de Cloudflare pour ce jeu de données.
const QUERY = `query ($account: string, $script: string, $since: string, $until: string) {
  viewer {
    accounts(filter: { accountTag: $account }) {
      workersInvocationsAdaptive(limit: 1000, filter: { scriptName: $script, datetime_geq: $since, datetime_leq: $until }) {
        sum { requests errors }
      }
    }
  }
}`;

/**
 * Requêtes et erreurs d'un Worker entre deux instants. Lève une erreur claire si le jeton n'a pas
 * le droit de lire les statistiques : une surveillance muette serait pire qu'une surveillance absente.
 * @param {{ accountId: string, token: string, script: string, since: Date, until?: Date, fetcher?: typeof fetch }} input
 * @returns {Promise<{ requests: number, errors: number }>}
 */
export async function workerErrors({ accountId, token, script, since, until = new Date(), fetcher = fetch }) {
  const res = await fetcher('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      query: QUERY,
      variables: { account: accountId, script, since: since.toISOString(), until: until.toISOString() }
    }),
    signal: AbortSignal.timeout(15_000)
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body || body.errors?.length) {
    const detail = body?.errors?.map((error) => error.message).join(', ') || `réponse ${res.status}`;
    throw new Error(
      `Statistiques Cloudflare illisibles pour ${script} (${detail}). Le jeton CLOUDFLARE_API_TOKEN doit avoir le droit « Account Analytics : Read ».`
    );
  }
  const rows = body.data?.viewer?.accounts?.[0]?.workersInvocationsAdaptive ?? [];
  return rows.reduce(
    (total, row) => ({ requests: total.requests + (row.sum?.requests ?? 0), errors: total.errors + (row.sum?.errors ?? 0) }),
    { requests: 0, errors: 0 }
  );
}
