#!/usr/bin/env node
/**
 * LIGHTFRAME — Garde-fou des migrations D1 depuis la dernière version publiée.
 *
 * Une mise à jour ratée remet le code en arrière, jamais la base. Donc :
 *  - une migration déjà publiée ne se modifie ni ne se supprime (les bases la
 *    considèrent appliquée) ;
 *  - une nouvelle migration destructive (DROP, RENAME) n'est admise que dans
 *    une version majeure (commit marqué « BREAKING CHANGE » ou « type!: »).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const DESTRUCTIVE = /\b(DROP\s+(TABLE|COLUMN|INDEX|VIEW|TRIGGER)|RENAME\s+(TO|COLUMN))\b/i;

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

function lastTag() {
  try {
    return git(['describe', '--tags', '--abbrev=0', '--match', 'v*']);
  } catch {
    return null;
  }
}

const tag = lastTag();
if (!tag) {
  console.log('Aucune version publiée : rien à comparer.');
  process.exit(0);
}

const changes = git(['diff', '--name-status', `${tag}..HEAD`, '--', 'migrations/'])
  .split('\n')
  .filter(Boolean)
  .map((line) => line.split('\t'));

const breaking = /BREAKING CHANGE|^\w+(\([^)]*\))?!:/m.test(git(['log', `${tag}..HEAD`, '--format=%B']));
const errors = [];

for (const [status, file, renamed] of changes) {
  if (status !== 'A') {
    errors.push(`${renamed ?? file} : migration déjà publiée dans ${tag}, modifiée (${status}). Créez une nouvelle migration.`);
    continue;
  }
  const sql = readFileSync(file, 'utf8').replace(/--.*$/gm, '');
  if (DESTRUCTIVE.test(sql) && !breaking) {
    errors.push(`${file} : migration destructive (DROP/RENAME) hors version majeure.`);
  }
}

if (errors.length > 0) {
  console.error(`✗ Migrations refusées depuis ${tag} :\n  ${errors.join('\n  ')}`);
  process.exit(1);
}
console.log(`✓ Migrations compatibles depuis ${tag} (${changes.length} nouvelle(s)).`);
