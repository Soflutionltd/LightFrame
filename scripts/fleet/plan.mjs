#!/usr/bin/env node
/**
 * LIGHTFRAME — Plan d'une mise à jour de flotte : quels sites, vers quelle version.
 *
 * Variables (GitHub Actions) ou options (local) :
 *   SITES   / --sites    « auto » ou slugs séparés par des virgules
 *   VERSION / --version  tag visé (vide = dernière version publiée)
 *   WAVE    / --wave     vague ouverte par ce lancement (vide = aucune)
 *   GH_TOKEN, GITHUB_REPOSITORY  pour lire la dernière version publiée
 *
 * Règle, pour SITES=auto (nuit, publication d'une version) :
 *   correctif → toujours ; mineure → si le site garde les mises à jour auto ;
 *   majeure → jamais. Des sites nommés explicitement (bouton de l'admin, lancement
 *   manuel) reçoivent la version dès qu'elle est plus récente que la leur.
 *
 * Vagues (SITES=auto) : seuls les sites des vagues déjà ouvertes pour cette version sont
 * retenus. La vague 0 l'est toujours ; les suivantes s'ouvrent à la main (WAVE, puis
 * instances/rollout.json, voir scripts/lib/waves.mjs). Un site nommé n'attend personne.
 *
 * Sorties : tag, count, matrix ({ include: [...] }) dans GITHUB_OUTPUT, et un
 * tableau récapitulatif dans le résumé de l'exécution.
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseVersion, updateKind, updatePolicy } from '../../src/lib/utils/semver.js';
import { openWave, parseWaveInput, readRollout } from '../lib/waves.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
// Sites déployés avant l'existence de /api/lightframe/status.
const PRE_STATUS_VERSION = '1.0.0';

function option(name, envName) {
  const index = process.argv.indexOf(`--${name}`);
  if (index !== -1) return process.argv[index + 1] ?? '';
  return process.env[envName] ?? '';
}

async function latestTag() {
  const repo = process.env.GITHUB_REPOSITORY;
  const token = process.env.GH_TOKEN;
  if (!repo || !token) throw new Error('Version à préciser (--version vX.Y.Z) hors GitHub Actions.');

  const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' }
  });
  if (!res.ok) throw new Error(`Dernière version introuvable (GitHub ${res.status}).`);
  return (await res.json()).tag_name;
}

/** État déclaré par le site. `null` si injoignable. */
async function siteStatus(url) {
  try {
    const res = await fetch(`${url}/api/lightframe/status`, { signal: AbortSignal.timeout(10_000) });
    if (res.status === 404) return { version: PRE_STATUS_VERSION, autoUpdate: true, legacy: true };
    if (!res.ok) return null;
    const body = await res.json();
    parseVersion(body.version);
    return { version: body.version, autoUpdate: body.autoUpdate !== false, legacy: false };
  } catch {
    return null;
  }
}

function decide(site, status, target, requested, lastOpenWave) {
  if (requested && !requested.has(site.slug)) return { deploy: false, reason: 'non demandé' };
  if (!requested && site.wave > lastOpenWave) return { deploy: false, reason: `vague ${site.wave} pas encore ouverte` };
  if (!status) {
    return requested
      ? { deploy: true, reason: 'demandé, état illisible' }
      : { deploy: false, reason: 'injoignable' };
  }

  const kind = updateKind(status.version, target);
  if (!kind) return { deploy: false, reason: 'déjà à jour' };
  if (requested) return { deploy: true, reason: 'demandé' };

  const policy = updatePolicy(status.version, target, status.autoUpdate);
  if (policy === 'automatic') return { deploy: true, reason: kind === 'patch' ? 'correctif' : 'mise à jour auto' };
  return { deploy: false, reason: kind === 'major' ? 'majeure : au clic' : 'mises à jour auto désactivées' };
}

async function main() {
  const sitesInput = option('sites', 'SITES').trim() || 'auto';
  const tag = option('version', 'VERSION').trim() || (await latestTag());
  const target = `${parseVersion(tag).major}.${parseVersion(tag).minor}.${parseVersion(tag).patch}`;

  const requested =
    sitesInput === 'auto' ? null : new Set(sitesInput.split(',').map((slug) => slug.trim()).filter(Boolean));

  const fleet = JSON.parse(readFileSync(join(ROOT, 'instances', 'fleet.json'), 'utf8'));
  if (requested) {
    const unknown = [...requested].filter((slug) => !fleet.sites.some((site) => site.slug === slug));
    if (unknown.length > 0) throw new Error(`Sites inconnus de la flotte : ${unknown.join(', ')}`);
  }

  // Vague 0 (démo) d'abord : si elle casse, personne d'autre n'est touché.
  const rollout = readRollout(join(ROOT, 'instances', 'rollout.json'));
  const waveInput = parseWaveInput(option('wave', 'WAVE'), Math.max(...fleet.sites.map((site) => site.wave)));
  // La vague saisie dans ce lancement compte tout de suite, sans attendre que le fichier soit relu.
  const lastOpenWave = Math.max(openWave(rollout, tag), waveInput ?? 0);

  const ordered = [...fleet.sites].sort((a, b) => a.wave - b.wave);
  const rows = [];
  const include = [];

  for (const site of ordered) {
    const status = await siteStatus(site.url);
    const decision = decide(site, status, target, requested, lastOpenWave);
    rows.push({ site, status, decision });
    if (decision.deploy) {
      include.push({ slug: site.slug, config: site.config, url: site.url, check: site.check, split: site.split === true });
    }
  }

  const table = [
    `### Mise à jour vers ${tag} (${sitesInput}${requested ? '' : `, vagues 0 à ${lastOpenWave} ouvertes`})`,
    '',
    '| Site | Vague | Version actuelle | Décision |',
    '|---|---|---|---|',
    ...rows.map(
      ({ site, status, decision }) =>
        `| ${site.slug} | ${site.wave} | ${status ? status.version + (status.legacy ? ' (avant statut)' : '') : '—'} | ${decision.deploy ? '✅' : '⏭️'} ${decision.reason} |`
    )
  ].join('\n');

  console.log(table);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${table}\n`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `tag=${tag}\ncount=${include.length}\nmatrix=${JSON.stringify({ include })}\n`
    );
  }
}

main().catch((error) => {
  console.error(`✗ ${error instanceof Error ? error.message : error}`);
  process.exit(1);
});
