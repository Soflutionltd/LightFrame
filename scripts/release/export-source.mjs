#!/usr/bin/env node
/**
 * LIGHTFRAME — Copie du code destinée au dépôt public.
 *
 *   node scripts/release/export-source.mjs <dossier-du-dépôt-public> [--ref main]
 *
 * Remplace le contenu du dossier (son `.git` excepté) par celui du commit demandé, sans les
 * chemins marqués `export-ignore` dans `.gitattributes` : configurations de la flotte, notes
 * internes, workflows de publication. L'historique de ce dépôt ne part jamais : le dépôt public
 * reçoit un commit par export. Ce script ne commite ni ne pousse rien.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** Chemins qui ne doivent jamais se trouver dans une copie publique. */
const FORBIDDEN_PATHS = ['instances', 'updater/wrangler.toml', 'LIGHTFRAME_HANDOFF.md', 'research'];
/** Marques d'une configuration de flotte : identifiant de base ou liaison au service de mise à jour. */
const FORBIDDEN_CONFIG = /^[^#\n]*(database_id\s*=|binding\s*=\s*"UPDATER")/m;

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

const args = process.argv.slice(2);
const refIndex = args.indexOf('--ref');
const ref = refIndex === -1 ? 'main' : args[refIndex + 1];
const target = args.find((arg, index) => !arg.startsWith('--') && index !== refIndex + 1);
if (!target || !ref) fail('Usage : node scripts/release/export-source.mjs <dossier-du-dépôt-public> [--ref main]');

const destination = resolve(target);
if (!existsSync(join(destination, '.git'))) fail(`${destination} n'est pas un dépôt git : clonez d'abord le dépôt public.`);
const here = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
if (destination === here || destination.startsWith(`${here}/`)) fail('Le dossier de destination est dans ce dépôt.');

const commit = execFileSync('git', ['rev-parse', '--short', `${ref}^{commit}`], { encoding: 'utf8' }).trim();

for (const entry of readdirSync(destination)) {
  if (entry !== '.git') rmSync(join(destination, entry), { recursive: true, force: true });
}

// `git archive` applique les `export-ignore` du commit exporté, pas ceux du dossier de travail.
const archive = spawnSync('git', ['archive', '--format=tar', commit], { cwd: here, maxBuffer: 1024 ** 3 });
if (archive.status !== 0) fail(`git archive a échoué : ${archive.stderr}`);
const extract = spawnSync('tar', ['-x', '-C', destination], { input: archive.stdout });
if (extract.status !== 0) fail(`tar a échoué : ${extract.stderr}`);

for (const path of FORBIDDEN_PATHS) {
  if (existsSync(join(destination, path))) fail(`${path} est dans la copie : vérifier .gitattributes.`);
}
for (const file of execFileSync('git', ['-C', destination, 'ls-files', '--others', '--cached', '--exclude-standard', '*.toml'], { encoding: 'utf8' }).split('\n').filter(Boolean)) {
  if (existsSync(join(destination, file)) && FORBIDDEN_CONFIG.test(readFileSync(join(destination, file), 'utf8'))) fail(`${file} porte une configuration de flotte.`);
}

console.log(`✓ ${destination} contient le code du commit ${commit}. Rien n'est commité.`);
