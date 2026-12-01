/**
 * LIGHTFRAME — Versions (MAJEUR.MINEUR.CORRECTIF) et règle de mise à jour.
 *
 * JavaScript pur, sans dépendance : partagé par l'admin (TypeScript) et par
 * les scripts de déploiement de flotte (Node, hors build).
 */

/** @typedef {{ major: number, minor: number, patch: number }} Version */
/** @typedef {'patch' | 'minor' | 'major'} UpdateKind */

const VERSION_RE = /^v?(\d+)\.(\d+)\.(\d+)$/;

/**
 * Lit « 1.2.3 » ou « v1.2.3 ». Lève sur tout autre format : une version
 * illisible ne doit jamais être prise pour une version ancienne.
 * @param {string} value
 * @returns {Version}
 */
export function parseVersion(value) {
  const match = VERSION_RE.exec(String(value).trim());
  if (!match) throw new Error(`Version illisible : « ${value} » (attendu MAJEUR.MINEUR.CORRECTIF)`);
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) };
}

/**
 * Négatif si a < b, 0 si égales, positif si a > b.
 * @param {string} a
 * @param {string} b
 */
export function compareVersions(a, b) {
  const x = parseVersion(a);
  const y = parseVersion(b);
  return x.major - y.major || x.minor - y.minor || x.patch - y.patch;
}

/**
 * Nature du passage de `current` à `target`, ou `null` si rien à installer.
 * @param {string} current
 * @param {string} target
 * @returns {UpdateKind | null}
 */
export function updateKind(current, target) {
  if (compareVersions(target, current) <= 0) return null;
  const x = parseVersion(current);
  const y = parseVersion(target);
  if (y.major !== x.major) return 'major';
  if (y.minor !== x.minor) return 'minor';
  return 'patch';
}

/**
 * Comment la mise à jour vers `target` s'applique à un site.
 *  - correctif : toujours automatique (sécurité), même réglage décoché ;
 *  - mineure   : automatique si le site l'autorise, sinon au clic ;
 *  - majeure   : jamais automatique, au clic seulement.
 * @param {string} current
 * @param {string} target
 * @param {boolean} autoUpdate
 * @returns {'none' | 'automatic' | 'manual'}
 */
export function updatePolicy(current, target, autoUpdate) {
  const kind = updateKind(current, target);
  if (kind === null) return 'none';
  if (kind === 'patch') return 'automatic';
  if (kind === 'minor') return autoUpdate ? 'automatic' : 'manual';
  return 'manual';
}

/**
 * Même question pour une instance auto-hébergée, où la case « mises à jour automatiques »
 * décide seule : cochée, correctifs et mineures s'installent ; décochée, rien ne s'installe sans
 * clic. Une version majeure attend toujours un clic.
 * @param {string} current
 * @param {string} target
 * @param {boolean} autoUpdate
 * @returns {'none' | 'automatic' | 'manual'}
 */
export function selfHostedUpdatePolicy(current, target, autoUpdate) {
  const kind = updateKind(current, target);
  if (kind === null) return 'none';
  return autoUpdate && kind !== 'major' ? 'automatic' : 'manual';
}
