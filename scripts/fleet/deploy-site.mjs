#!/usr/bin/env node
/**
 * LIGHTFRAME — Déploie une version sur un site de la flotte, vérifie, et remet
 * en arrière si le site ne répond pas correctement.
 *
 * Variables : SLUG, CONFIG (wrangler.toml du site), URL, CHECK (JSON : chemins
 * à vérifier), VERSION (tag vX.Y.Z), DRY_RUN=1 pour simuler, PAGESPEED_API_KEY
 * (facultative : clé Google commune, posée comme secret sur chaque site),
 * OBSERVE_MINUTES (durée de la surveillance après le déploiement, 0 = aucune ;
 * elle demande CLOUDFLARE_API_TOKEN et CLOUDFLARE_ACCOUNT_ID).
 * Le build (.svelte-kit/cloudflare) doit déjà être présent.
 *
 * Étapes : migrations D1 → mémorisation de la version active → déploiement →
 * contrôle (version annoncée + pages clés) → surveillance (le site continue de
 * répondre, peu d'erreurs dans les statistiques de Cloudflare) → retour à la
 * version précédente en cas d'échec. Les migrations ne sont jamais défaites :
 * elles doivent rester additives hors version majeure (voir check-migrations.mjs).
 */
import { parseJsonOutput, putSecrets, wrangler } from '../lib/instance.mjs';
import { errorVerdict, workerErrors } from '../lib/observe.mjs';
import { parseVersion } from '../../src/lib/utils/semver.js';

const ATTEMPTS = 6;
const WAIT_MS = 10_000;
/** Intervalle entre deux relevés pendant la surveillance. */
const OBSERVE_EVERY_MS = 30_000;

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Variable manquante : ${name}`);
  return value;
}

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));

/** Id de la version active, `null` si le Worker n'a jamais été déployé. */
function activeVersion(config) {
  try {
    const status = parseJsonOutput(wrangler(['deployments', 'status', '--json', '--config', config], { capture: true }));
    return status.versions?.[0]?.version_id ?? null;
  } catch {
    return null;
  }
}

async function healthy(url, checks, expected) {
  const res = await fetch(`${url}/api/lightframe/status`, {
    headers: { 'cache-control': 'no-cache' },
    signal: AbortSignal.timeout(10_000)
  });
  if (!res.ok) return `statut ${res.status}`;
  const body = await res.json();
  if (body.version !== expected) return `version ${body.version} au lieu de ${expected}`;

  for (const path of checks) {
    const page = await fetch(`${url}${path}`, { signal: AbortSignal.timeout(10_000) });
    if (page.status >= 400) return `${path} → ${page.status}`;
  }
  return null;
}

async function main() {
  const slug = required('SLUG');
  const config = required('CONFIG');
  const url = required('URL');
  const tag = required('VERSION');
  const checks = JSON.parse(process.env.CHECK || '["/"]');
  const dryRun = process.env.DRY_RUN === '1';
  const { major, minor, patch } = parseVersion(tag);
  const expected = `${major}.${minor}.${patch}`;

  const observeMinutes = Number(process.env.OBSERVE_MINUTES ?? '0');
  if (!Number.isFinite(observeMinutes) || observeMinutes < 0) throw new Error(`OBSERVE_MINUTES invalide : ${process.env.OBSERVE_MINUTES}`);
  const analytics = { accountId: process.env.CLOUDFLARE_ACCOUNT_ID ?? '', token: process.env.CLOUDFLARE_API_TOKEN ?? '', script: slug };

  console.log(`→ ${slug} : installation de ${tag}${dryRun ? ' (simulation)' : ''}`);

  // Vérifié avant de toucher au site : une surveillance qui ne peut pas lire les statistiques
  // arrête la mise à jour ici, sans rien avoir déployé.
  if (observeMinutes > 0 && !dryRun) {
    if (!analytics.accountId || !analytics.token) throw new Error('Surveillance demandée sans CLOUDFLARE_API_TOKEN ou CLOUDFLARE_ACCOUNT_ID.');
    await workerErrors({ ...analytics, since: new Date(Date.now() - 60_000) });
  }

  wrangler(['d1', 'migrations', 'apply', 'AUTH_DB', '--remote', '--config', config], { dryRun });

  // Clé PageSpeed commune à la flotte : posée avant de noter la version active,
  // pour qu'un retour arrière revienne à une version qui la connaît déjà.
  const pageSpeedKey = process.env.PAGESPEED_API_KEY?.trim();
  if (pageSpeedKey) {
    putSecrets({ PAGESPEED_API_KEY: pageSpeedKey }, { config, dryRun });
    console.log('  clé PageSpeed commune posée');
  }

  const previous = dryRun ? null : activeVersion(config);
  console.log(`  version active avant déploiement : ${previous ?? 'aucune'}`);

  const deployedAt = new Date();
  wrangler(['deploy', '--config', config, '--message', `LightFrame ${tag}`], { dryRun });
  if (dryRun) return;

  const rollBack = (problem) => {
    if (previous) {
      wrangler(['rollback', previous, '--name', slug, '--message', `Retour automatique : ${tag} a échoué (${problem})`]);
      throw new Error(`${slug} en échec (${problem}) : revenu à la version ${previous}.`);
    }
    throw new Error(`${slug} en échec (${problem}) et aucune version précédente vers laquelle revenir.`);
  };

  let problem = 'jamais vérifié';
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      problem = await healthy(url, checks, expected);
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
    }
    if (!problem) break;
    console.log(`  contrôle ${attempt}/${ATTEMPTS} : ${problem}`);
    if (attempt < ATTEMPTS) await sleep(WAIT_MS);
  }
  if (problem) rollBack(problem);
  console.log(`✓ ${slug} répond en ${expected}`);

  // Surveillance : un défaut qui n'apparaît qu'avec de vraies visites retire la version, et l'échec
  // de ce site arrête la suite des vagues.
  // Un défaut doit se voir sur deux relevés d'affilée : une coupure réseau d'un instant, côté
  // GitHub ou Cloudflare, ne retire pas une version saine.
  const until = deployedAt.getTime() + observeMinutes * 60_000;
  let previousTrouble = null;
  while (Date.now() < until) {
    await sleep(Math.min(OBSERVE_EVERY_MS, Math.max(0, until - Date.now())));
    let trouble;
    try {
      trouble = (await healthy(url, checks, expected)) ?? errorVerdict(await workerErrors({ ...analytics, since: deployedAt }));
    } catch (error) {
      trouble = error instanceof Error ? error.message : String(error);
    }
    if (trouble) console.log(`  surveillance : ${trouble}`);
    if (trouble && previousTrouble) rollBack(`surveillance : ${trouble}`);
    previousTrouble = trouble;
  }
  // Un défaut vu au tout dernier relevé n'a pas pu être confirmé : la version n'est pas déclarée saine.
  if (previousTrouble) rollBack(`surveillance : ${previousTrouble}`);
  if (observeMinutes > 0) console.log(`✓ ${slug} surveillé ${observeMinutes} min sans défaut`);
}

main().catch((error) => {
  console.error(`✗ ${error instanceof Error ? error.message : error}`);
  process.exit(1);
});
