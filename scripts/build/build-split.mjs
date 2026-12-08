#!/usr/bin/env node
/**
 * LIGHTFRAME — `npm run build:split` : les deux sorties d'un site découpé, avec un même nom de
 * version, puis les fichiers de l'application versés dans les pages.
 *
 *   LF_BUILD_ID=v1.9.0-abc1234 npm run build:split
 *
 * Résultat : `.svelte-kit/cloudflare` (application, inchangée) et `.svelte-kit-pages/cloudflare`
 * (pages publiques + tous les fichiers `/_app/immutable`). Un site non découpé n'utilise que le
 * premier.
 */
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeAppAssets } from './merge-app-assets.mjs';

if (!process.env.LF_BUILD_ID) throw new Error('LF_BUILD_ID manquant : les deux sorties doivent porter le même nom de version');

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
execFileSync('npm', ['run', 'build'], { stdio: 'inherit', cwd: root });
execFileSync('npm', ['run', 'build:pages'], { stdio: 'inherit', cwd: root });
const { copied, shared } = mergeAppAssets(root);
console.log(`Fichiers de l'application versés dans les pages : ${copied} ajoutés, ${shared} déjà présents à l'identique.`);
