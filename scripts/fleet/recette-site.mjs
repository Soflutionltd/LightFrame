#!/usr/bin/env node
/**
 * LIGHTFRAME — Désigne l'instance de recette : le site de instances/fleet.json marqué `"recette": true`.
 *
 * La recette reçoit n'importe quelle branche avant sa publication (workflow « Recette ») ; aucun
 * client ne s'y trouve. Sorties (GITHUB_OUTPUT) : slug, config, url, check, version (vX.Y.Z du
 * package.json de la branche installée), split (`1` si la recette est découpée en trois Workers,
 * voir split.mjs).
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const fleet = JSON.parse(readFileSync(join(ROOT, 'instances', 'fleet.json'), 'utf8'));
const sites = fleet.sites.filter((site) => site.recette === true);

if (sites.length !== 1) {
  console.error(`✗ Une seule instance de recette attendue dans instances/fleet.json ("recette": true), ${sites.length} trouvée(s).`);
  process.exit(1);
}

const [site] = sites;
const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const outputs = {
  slug: site.slug,
  config: site.config,
  url: site.url,
  check: JSON.stringify(site.check ?? ['/']),
  version: `v${version}`,
  split: site.split === true ? '1' : ''
};

console.log(`Recette : ${site.slug} (${site.url}), version ${outputs.version}`);
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(outputs).map(([key, value]) => `${key}=${value}\n`).join(''));
}
