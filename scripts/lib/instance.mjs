/**
 * LIGHTFRAME — Outils partagés des scripts d'instance (nouveau site, rotation de clé).
 *
 * Wrangler est appelé en v4 explicite : les dépendances du projet embarquent
 * encore une v3, qui ne connaît pas `[secrets] required`.
 */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const WRANGLER = ['--yes', 'wrangler@4'];

/**
 * Lance wrangler dans `cwd`. `capture` renvoie la sortie standard au lieu de l'afficher.
 * En `dryRun`, la commande est seulement affichée.
 */
export function wrangler(args, { cwd, capture = false, dryRun = false } = {}) {
  const printable = `npx wrangler ${args.join(' ')}`;
  if (dryRun) {
    console.log(`  [simulation] ${printable}${cwd ? `   (dans ${cwd})` : ''}`);
    return '';
  }

  const result = spawnSync('npx', [...WRANGLER, ...args], {
    cwd,
    encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : ['ignore', 'inherit', 'inherit'],
    env: { ...process.env, CI: '1' }
  });

  if (result.error) throw result.error;
  if (result.status !== 0) {
    const detail = capture ? `\n${result.stderr || result.stdout}` : '';
    throw new Error(`Échec de « ${printable} »${detail}`);
  }
  return capture ? result.stdout : '';
}

/** Première portion JSON d'une sortie wrangler (les bannières précèdent parfois le JSON). */
export function parseJsonOutput(output) {
  const start = output.search(/[[{]/);
  if (start === -1) throw new Error(`Sortie JSON attendue, reçu : ${output.slice(0, 200)}`);
  return JSON.parse(output.slice(start));
}

/** Clé aléatoire pour BETTER_AUTH_SECRET (256 bits). */
export function generateSecret() {
  return randomBytes(32).toString('base64url');
}

/**
 * Pose des secrets sur le Worker de `cwd` sans jamais les afficher ni les
 * laisser dans l'historique du shell. Crée le Worker s'il n'existe pas encore.
 * `config` vise un wrangler.toml précis (flotte) au lieu de celui de `cwd`.
 */
export function putSecrets(secrets, { cwd, config, dryRun = false } = {}) {
  const names = Object.keys(secrets);
  if (names.length === 0) return;

  if (dryRun) {
    console.log(`  [simulation] npx wrangler secret bulk <fichier temporaire>   (${names.join(', ')})`);
    return;
  }

  const dir = mkdtempSync(join(tmpdir(), 'lf-secrets-'));
  const file = join(dir, 'secrets.json');
  try {
    writeFileSync(file, JSON.stringify(secrets), { mode: 0o600 });
    wrangler(['secret', 'bulk', file, ...(config ? ['--config', config] : [])], { cwd });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Exécute une requête SQL sur la base AUTH_DB de l'instance et renvoie les lignes. */
export function queryRemote(sql, { cwd }) {
  const output = wrangler(['d1', 'execute', 'AUTH_DB', '--remote', '--json', '--command', sql], {
    cwd,
    capture: true
  });
  const payload = parseJsonOutput(output);
  const first = Array.isArray(payload) ? payload[0] : payload;
  return first?.results ?? [];
}

/** Échappe une valeur texte pour une requête SQL écrite dans un fichier. */
export function sqlString(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}
