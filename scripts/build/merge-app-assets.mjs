#!/usr/bin/env node
/**
 * LIGHTFRAME — Verse les fichiers du build de l'application (`/_app/immutable/…`) dans la sortie
 * « pages ».
 *
 * Sur un site découpé (scripts/fleet/split.mjs), l'aiguillage envoie toujours `/_app/immutable/`
 * au Worker des pages : c'est lui qui sert aussi les scripts et feuilles de style de
 * l'administration. Les noms portent l'empreinte de leur contenu, donc un même nom dans les deux
 * builds doit avoir le même contenu ; sinon l'un des deux écrans casserait, et le versement échoue.
 *
 * Les deux builds doivent aussi porter le même nom de version (LF_BUILD_ID) : `/_app/version.json`
 * vient du Worker des pages, et l'application le compare au sien.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const APP_OUTPUT = '.svelte-kit/cloudflare';
export const PAGES_OUTPUT = '.svelte-kit-pages/cloudflare';
const IMMUTABLE = join('_app', 'immutable');
const VERSION_FILE = join('_app', 'version.json');

/** @param {string} dir @returns {string[]} chemins de tous les fichiers sous `dir` */
function listFiles(dir) {
	return readdirSync(dir, { withFileTypes: true, recursive: true })
		.filter((entry) => entry.isFile())
		.map((entry) => join(entry.parentPath, entry.name));
}

/**
 * @param {string} rootDir racine du projet
 * @returns {{ copied: number, shared: number }} fichiers ajoutés aux pages, fichiers déjà présents à l'identique
 */
export function mergeAppAssets(rootDir) {
	const appDir = join(rootDir, APP_OUTPUT);
	const pagesDir = join(rootDir, PAGES_OUTPUT);
	for (const dir of [appDir, pagesDir]) {
		if (!existsSync(join(dir, VERSION_FILE))) throw new Error(`Build absent : ${relative(rootDir, dir)} (lancer npm run build:split)`);
	}

	const appVersion = readFileSync(join(appDir, VERSION_FILE), 'utf8');
	const pagesVersion = readFileSync(join(pagesDir, VERSION_FILE), 'utf8');
	if (appVersion !== pagesVersion) {
		throw new Error(`Noms de version différents : application ${appVersion.trim()}, pages ${pagesVersion.trim()} (même LF_BUILD_ID requis)`);
	}

	const source = join(appDir, IMMUTABLE);
	let copied = 0;
	let shared = 0;
	for (const file of listFiles(source)) {
		const target = join(pagesDir, IMMUTABLE, relative(source, file));
		if (existsSync(target)) {
			if (!readFileSync(target).equals(readFileSync(file))) {
				throw new Error(`Même nom, contenus différents : ${relative(pagesDir, target)}`);
			}
			shared++;
			continue;
		}
		mkdirSync(dirname(target), { recursive: true });
		copyFileSync(file, target);
		copied++;
	}
	return { copied, shared };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const { copied, shared } = mergeAppAssets(resolve(dirname(fileURLToPath(import.meta.url)), '..', '..'));
	console.log(`Fichiers de l'application versés dans les pages : ${copied} ajoutés, ${shared} déjà présents à l'identique.`);
}
