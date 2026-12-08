#!/usr/bin/env node
/**
 * LIGHTFRAME — Déploie une version sur un site de la flotte, vérifie, et remet
 * en arrière si le site ne répond pas correctement.
 *
 * Variables : SLUG, CONFIG (wrangler.toml du site), URL (adresse contrôlée ; pour
 * un site découpé, c'est toujours l'adresse workers.dev de son aiguillage, que
 * son domaine soit déjà basculé ou non), CHECK (JSON : chemins
 * à vérifier), VERSION (tag vX.Y.Z), DRY_RUN=1 pour simuler, PAGESPEED_API_KEY
 * (facultative : clé Google commune, posée comme secret sur chaque site),
 * OBSERVE_MINUTES (durée de la surveillance après le déploiement, 0 = aucune ;
 * elle demande CLOUDFLARE_API_TOKEN et CLOUDFLARE_ACCOUNT_ID), SPLIT=1 pour un
 * site découpé en trois Workers (voir split.mjs).
 * Le build doit déjà être présent : .svelte-kit/cloudflare, et pour un site
 * découpé aussi .svelte-kit-pages/cloudflare (npm run build:split).
 *
 * Étapes : migrations D1 → mémorisation des versions actives → déploiement
 * (site découpé : application, puis pages, puis aiguillage, qui a besoin des
 * deux autres) → contrôle (version annoncée, nom de build servi aux visiteurs,
 * pages clés) → surveillance (le site continue de répondre, peu d'erreurs dans
 * les statistiques de Cloudflare) → retour de chaque Worker à sa version
 * précédente en cas d'échec. Les migrations ne sont jamais défaites : elles
 * doivent rester additives hors version majeure (voir check-migrations.mjs).
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseJsonOutput, putSecrets, wrangler } from '../lib/instance.mjs';
import { errorVerdict, workerErrors } from '../lib/observe.mjs';
import { parseVersion } from '../../src/lib/utils/semver.js';
import { builtVersion, gatewayWorkerName, pagesWorkerName, writeSplitConfigs } from './split.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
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

/**
 * `null` si le site répond comme attendu, sinon le problème vu.
 * `build` : nom de build que doivent servir les pages d'un site découpé (`/_app/version.json` vient
 * du Worker des pages, `/api/lightframe/status` de l'application).
 */
async function healthy(url, checks, expected, build) {
  const res = await fetch(`${url}/api/lightframe/status`, {
    headers: { 'cache-control': 'no-cache' },
    signal: AbortSignal.timeout(10_000)
  });
  if (!res.ok) return `statut ${res.status}`;
  const body = await res.json();
  if (body.version !== expected) return `version ${body.version} au lieu de ${expected}`;

  if (build) {
    const served = await fetch(`${url}/_app/version.json`, { headers: { 'cache-control': 'no-cache' }, signal: AbortSignal.timeout(10_000) });
    if (!served.ok) return `/_app/version.json → ${served.status}`;
    const { version } = await served.json();
    if (version !== build) return `pages en build ${version} au lieu de ${build}`;
  }

  for (const path of checks) {
    const page = await fetch(`${url}${path}`, { signal: AbortSignal.timeout(10_000) });
    if (page.status >= 400) return `${path} → ${page.status}`;
  }
  return null;
}

async function main() {
  const slug = required('SLUG');
  const config = required('CONFIG');
  const split = process.env.SPLIT === '1';
  // Site découpé : contrôlé par l'aiguillage lui-même. Son domaine peut encore servir l'application
  // seule (bascule pas encore faite), et le contrôle passerait alors sans voir ni pages ni aiguillage.
  const url = split
    ? `https://${gatewayWorkerName(slug)}.${JSON.parse(readFileSync(join(ROOT, 'instances', 'fleet.json'), 'utf8')).workersSubdomain}.workers.dev`
    : required('URL');
  const tag = required('VERSION');
  const checks = JSON.parse(process.env.CHECK || '["/"]');
  const dryRun = process.env.DRY_RUN === '1';
  const { major, minor, patch } = parseVersion(tag);
  const expected = `${major}.${minor}.${patch}`;

  const observeMinutes = Number(process.env.OBSERVE_MINUTES ?? '0');
  if (!Number.isFinite(observeMinutes) || observeMinutes < 0) throw new Error(`OBSERVE_MINUTES invalide : ${process.env.OBSERVE_MINUTES}`);
  const analytics = { accountId: process.env.CLOUDFLARE_ACCOUNT_ID ?? '', token: process.env.CLOUDFLARE_API_TOKEN ?? '' };

  // Site découpé : application, pages, puis aiguillage (ses liaisons visent les deux autres).
  // Les configs des pages et de l'aiguillage sont tirées de celle de l'application.
  const build = split ? builtVersion(ROOT) : null;
  const splitConfigs = split ? writeSplitConfigs({ slug, config, rootDir: ROOT }) : null;
  const workers = splitConfigs
    ? [
        { name: slug, config },
        { name: pagesWorkerName(slug), config: splitConfigs.pages },
        { name: gatewayWorkerName(slug), config: splitConfigs.gateway }
      ]
    : [{ name: slug, config }];

  console.log(`→ ${slug} : installation de ${tag}${split ? ` (découpé, build ${build}, contrôlé sur ${url})` : ''}${dryRun ? ' (simulation)' : ''}`);

  // Vérifié avant de toucher au site : une surveillance qui ne peut pas lire les statistiques
  // arrête la mise à jour ici, sans rien avoir déployé.
  if (observeMinutes > 0 && !dryRun) {
    if (!analytics.accountId || !analytics.token) throw new Error('Surveillance demandée sans CLOUDFLARE_API_TOKEN ou CLOUDFLARE_ACCOUNT_ID.');
    await workerErrors({ ...analytics, script: slug, since: new Date(Date.now() - 60_000) });
  }

  wrangler(['d1', 'migrations', 'apply', 'AUTH_DB', '--remote', '--config', config], { dryRun });

  // Clé PageSpeed commune à la flotte : posée avant de noter la version active,
  // pour qu'un retour arrière revienne à une version qui la connaît déjà.
  const pageSpeedKey = process.env.PAGESPEED_API_KEY?.trim();
  if (pageSpeedKey) {
    putSecrets({ PAGESPEED_API_KEY: pageSpeedKey }, { config, dryRun });
    console.log('  clé PageSpeed commune posée');
  }

  for (const worker of workers) {
    worker.previous = dryRun ? null : activeVersion(worker.config);
    console.log(`  ${worker.name} : version active avant déploiement : ${worker.previous ?? 'aucune'}`);
  }

  /** Workers déjà déployés dans cette exécution, à remettre en arrière en cas d'échec. */
  const deployed = [];
  const rollBack = (problem) => {
    const restored = [];
    const orphans = [];
    const failed = [];
    // Ordre inverse : l'aiguillage d'abord, pour qu'il ne serve jamais un mélange de versions plus longtemps que nécessaire.
    for (const worker of [...deployed].reverse()) {
      if (!worker.previous) {
        orphans.push(worker.name);
        continue;
      }
      // Un retour qui échoue n'empêche pas celui des autres Workers : tous sont tentés, tous les échecs sont dits.
      try {
        wrangler(['rollback', worker.previous, '--name', worker.name, '--message', `Retour automatique : ${tag} a échoué (${problem})`]);
        restored.push(`${worker.name} → ${worker.previous}`);
      } catch (error) {
        failed.push(`${worker.name} (${error instanceof Error ? error.message : String(error)})`);
      }
    }
    const detail = [
      restored.length > 0 ? `revenu à ${restored.join(', ')}` : null,
      orphans.length > 0 ? `aucune version précédente pour ${orphans.join(', ')} (premier déploiement)` : null,
      failed.length > 0 ? `RETOUR IMPOSSIBLE pour ${failed.join(', ')}` : null
    ].filter(Boolean);
    throw new Error(`${slug} en échec (${problem})${detail.length > 0 ? ` : ${detail.join(' ; ')}` : ''}.`);
  };

  const deployedAt = new Date();
  for (const worker of workers) {
    try {
      wrangler(['deploy', '--config', worker.config, '--message', `LightFrame ${tag}`], { dryRun });
    } catch (error) {
      rollBack(`déploiement de ${worker.name} : ${error instanceof Error ? error.message : String(error)}`);
    }
    deployed.push(worker);
  }
  if (dryRun) return;

  let problem = 'jamais vérifié';
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      problem = await healthy(url, checks, expected, build);
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
    }
    if (!problem) break;
    console.log(`  contrôle ${attempt}/${ATTEMPTS} : ${problem}`);
    if (attempt < ATTEMPTS) await sleep(WAIT_MS);
  }
  if (problem) rollBack(problem);
  console.log(`✓ ${slug} répond en ${expected}`);

  /** Premier Worker du site dont les statistiques montrent trop d'erreurs, ou `null`. */
  const statsTrouble = async () => {
    for (const worker of workers) {
      const verdict = errorVerdict(await workerErrors({ ...analytics, script: worker.name, since: deployedAt }));
      if (verdict) return split ? `${worker.name} : ${verdict}` : verdict;
    }
    return null;
  };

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
      trouble = (await healthy(url, checks, expected, build)) ?? (await statsTrouble());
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
