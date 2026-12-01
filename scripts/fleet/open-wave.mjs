#!/usr/bin/env node
/**
 * LIGHTFRAME — Ouvre une vague pour une version : note dans instances/rollout.json que les sites
 * des vagues 0 à N peuvent recevoir cette version (voir scripts/lib/waves.mjs).
 *
 * Variables : WAVE (numéro de vague), VERSION (tag vX.Y.Z). Le workflow commite ensuite le fichier.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseVersion } from '../../src/lib/utils/semver.js';
import { parseWaveInput, readRollout, withOpenedWave } from '../lib/waves.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const FILE = join(ROOT, 'instances', 'rollout.json');

try {
  const tag = process.env.VERSION ?? '';
  parseVersion(tag);
  const fleet = JSON.parse(readFileSync(join(ROOT, 'instances', 'fleet.json'), 'utf8'));
  const wave = parseWaveInput(process.env.WAVE, Math.max(...fleet.sites.map((site) => site.wave)));
  if (wave === null) throw new Error('Variable manquante : WAVE');
  const next = withOpenedWave(readRollout(FILE), tag, wave);
  writeFileSync(FILE, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`✓ ${next.version} : vagues 0 à ${next.wave} ouvertes`);
} catch (error) {
  console.error(`✗ ${error instanceof Error ? error.message : error}`);
  process.exit(1);
}
