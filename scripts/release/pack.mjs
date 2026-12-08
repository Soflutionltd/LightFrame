#!/usr/bin/env node
/**
 * LIGHTFRAME — Fabrique l'archive d'une version et son manifeste signé.
 *
 *   node scripts/release/pack.mjs [--out dist/release] [--unsigned] [--notes-file notes.md]
 *
 * L'archive `lightframe-vX.Y.Z.zip` est le fichier unique de la distribution : la même pour une
 * première installation (install.mjs, à l'intérieur) et pour la mise à jour d'une instance
 * auto-hébergée. Elle contient le Worker déjà assemblé (aucune dépendance à installer), les
 * fichiers statiques, les migrations D1, une configuration neutre et `release.json`, qui décrit
 * le tout. Rien de l'éditeur n'y entre : le build est relancé ici sans aucune variable
 * `VITE_*` / `PUBLIC_*`, et la configuration vient du wrangler.toml neutre de la racine.
 *
 * `latest.json` (manifeste lu par le site et par les instances) est signé avec la clé privée
 * Ed25519 de RELEASE_SIGNING_KEY (PEM PKCS#8). `--unsigned` ne produit que l'archive, pour un
 * essai local.
 */
import { spawnSync } from 'node:child_process';
import { createHash, createPrivateKey, sign } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { archiveName, archiveUrl, MANIFEST_NAME } from '../../src/lib/release/manifest.js';
import { cleanNotes, durableObjectTags } from '../../src/lib/release/notes.js';
import { wrangler } from '../lib/instance.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Types servis par Cloudflare pour les fichiers statiques. Une extension inconnue arrête la fabrication. */
const CONTENT_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.map': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.xml': 'application/xml'
};

/**
 * Configuration placée dans l'archive, dérivée de la configuration neutre de la racine :
 * mêmes liaisons, chemins de l'archive, Worker déjà assemblé.
 * @param {string} neutral Contenu du wrangler.toml de la racine.
 */
export function archiveConfig(neutral) {
  for (const forbidden of ['database_id', 'UPDATER', 'INSTANCE_SLUG', 'account_id']) {
    if (new RegExp(`^\\s*[^#\\n]*\\b${forbidden}\\b`, 'm').test(neutral)) {
      throw new Error(`wrangler.toml de la racine : « ${forbidden} » ne doit pas figurer dans la configuration neutre.`);
    }
  }
  const replacements = [
    ['main = ".svelte-kit/cloudflare/_worker.js"', 'main = "worker/_worker.js"\n# Worker déjà assemblé par la fabrication de la version.\nno_bundle = true'],
    ['directory = ".svelte-kit/cloudflare"', 'directory = "assets"']
  ];
  let config = neutral;
  for (const [from, to] of replacements) {
    if (!config.includes(from)) throw new Error(`wrangler.toml de la racine : ligne attendue introuvable (${from}).`);
    config = config.replace(from, to);
  }
  return config;
}

/** @param {string} config @param {string} key */
function tomlValue(config, key) {
  const match = new RegExp(`^${key} = (.+)$`, 'm').exec(config);
  if (!match) throw new Error(`wrangler.toml : « ${key} » introuvable.`);
  return JSON.parse(match[1]);
}

/** Tous les fichiers de `dir`, en chemins relatifs avec des « / », triés. @param {string} dir */
function listFiles(dir) {
  const files = [];
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) files.push(relative(dir, full).split('\\').join('/'));
    }
  };
  walk(dir);
  return files.sort();
}

/** Code serveur présent dans la sortie de l'adaptateur : il voyage dans worker/, déjà assemblé. */
const SERVER_FILES = new Set(['_worker.js', '_worker.js.map', '_sveltekit.js', '_sveltekit.js.map', '_cron-plan.js']);

/**
 * Fichiers statiques servis : la sortie de l'adaptateur moins ce que liste `.assetsignore`.
 * Chaque entrée porte l'empreinte attendue par l'API de Cloudflare (32 caractères hexadécimaux),
 * calculée ici pour que l'instance n'ait pas à le refaire pendant une mise à jour.
 * @param {string} outDir Dossier .svelte-kit/cloudflare.
 */
export function assetEntries(outDir) {
  const ignoreFile = join(outDir, '.assetsignore');
  if (!existsSync(ignoreFile)) throw new Error(`.assetsignore introuvable dans ${outDir} : le build n'est pas complet.`);
  const ignored = new Set(readFileSync(ignoreFile, 'utf8').split(/\r?\n/).filter(Boolean));
  for (const entry of ignored) {
    if (/[*?[\]!]/.test(entry)) throw new Error(`.assetsignore : motif non géré par la fabrication (${entry}).`);
  }
  ignored.add('.assetsignore');

  return listFiles(outDir)
    .filter((file) => !ignored.has(file))
    .map((file) => {
      const content = readFileSync(join(outDir, file));
      const extension = extname(file);
      const type = CONTENT_TYPES[extension];
      if (!type) throw new Error(`Type de fichier inconnu pour ${file} : ajoutez « ${extension} » à CONTENT_TYPES.`);
      return {
        path: `/${file}`,
        size: content.length,
        hash: createHash('sha256').update(content.toString('base64') + extension.slice(1)).digest('hex').slice(0, 32),
        type
      };
    });
}

/**
 * Règles lues par Cloudflare dans le dossier des fichiers statiques (`_headers`, `_redirects`) :
 * Wrangler les envoie avec la version, l'instance qui se met à jour doit faire de même.
 * @param {string} outDir
 */
export function assetsConfig(outDir) {
  const config = {};
  for (const file of ['_headers', '_redirects']) {
    const path = join(outDir, file);
    if (existsSync(path)) config[file] = readFileSync(path, 'utf8');
  }
  return config;
}

/**
 * Enveloppe signée de latest.json : la signature porte sur le texte exact de `payload`.
 * @param {object} manifest @param {string} privateKeyPem
 */
export function signManifest(manifest, privateKeyPem) {
  const payload = JSON.stringify(manifest);
  const signature = sign(null, Buffer.from(payload, 'utf8'), createPrivateKey(privateKeyPem)).toString('base64');
  return `${JSON.stringify({ payload, signature }, null, 2)}\n`;
}

function option(name) {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? null : (process.argv[index + 1] ?? '');
}

function run(command, args, { cwd = ROOT, env = process.env } = {}) {
  const result = spawnSync(command, args, { cwd, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Échec de « ${command} ${args.join(' ')} ».`);
}

function main() {
  const unsigned = process.argv.includes('--unsigned');
  const outRoot = resolve(ROOT, option('out') ?? 'dist/release');
  const signingKey = process.env.RELEASE_SIGNING_KEY;
  if (!unsigned && !signingKey) throw new Error('RELEASE_SIGNING_KEY absente : la version ne peut pas être signée (--unsigned pour un essai local).');

  const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const config = archiveConfig(readFileSync(join(ROOT, 'wrangler.toml'), 'utf8'));
  const stage = join(outRoot, 'stage');
  rmSync(outRoot, { recursive: true, force: true });
  mkdirSync(join(stage, 'worker'), { recursive: true });

  // Build sans aucune variable publique de l'environnement courant : elles finiraient dans le code distribué.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(VITE_|PUBLIC_)/.test(key)));
  run('npm', ['run', 'build'], { env });

  // Wrangler assemble le serveur en un seul module, comme au déploiement, mais sans rien envoyer.
  const bundleDir = join(outRoot, 'bundle');
  wrangler(['deploy', '--dry-run', '--minify', '--outdir', bundleDir, '--config', join(ROOT, 'wrangler.toml')], { cwd: ROOT });
  const modules = readdirSync(bundleDir).filter((file) => !file.endsWith('.map') && file !== 'README.md');
  if (modules.length !== 1 || modules[0] !== '_worker.js') {
    throw new Error(`Worker assemblé : un seul module _worker.js attendu, trouvé ${modules.join(', ')}.`);
  }
  cpSync(join(bundleDir, '_worker.js'), join(stage, 'worker', '_worker.js'));

  const outDir = join(ROOT, '.svelte-kit', 'cloudflare');
  const assets = assetEntries(outDir);
  // Le dossier garde .assetsignore, _headers et _redirects : Wrangler les lit à l'installation.
  for (const file of listFiles(outDir).filter((entry) => !SERVER_FILES.has(entry))) {
    cpSync(join(outDir, file), join(stage, 'assets', file));
  }

  const migrations = readdirSync(join(ROOT, 'migrations')).filter((file) => file.endsWith('.sql')).sort();
  cpSync(join(ROOT, 'migrations'), join(stage, 'migrations'), { recursive: true });

  writeFileSync(join(stage, 'wrangler.toml'), config);
  cpSync(join(ROOT, 'scripts', 'release', 'install.mjs'), join(stage, 'install.mjs'));
  cpSync(join(ROOT, 'scripts', 'release', 'INSTALL.md'), join(stage, 'INSTALL.md'));
  // Installation on your own server (Docker, celld, Caddy) : the same release, converted at start.
  cpSync(join(ROOT, 'deploy', 'vps'), join(stage, 'vps'), { recursive: true, filter: (path) => !path.endsWith('/.env') && !path.endsWith('.test.mjs') });
  cpSync(join(ROOT, 'LICENSE'), join(stage, 'LICENSE'));

  const release = {
    product: 'lightframe',
    version,
    // Version de Wrangler qui a assemblé le Worker : le script d'installation utilise la même.
    wrangler: JSON.parse(readFileSync(join(ROOT, 'node_modules', 'wrangler', 'package.json'), 'utf8')).version,
    worker: {
      main: 'worker/_worker.js',
      compatibilityDate: tomlValue(config, 'compatibility_date'),
      compatibilityFlags: tomlValue(config, 'compatibility_flags')
    },
    durableObjectTags: durableObjectTags(config),
    migrations,
    assetsConfig: assetsConfig(outDir),
    assets
  };
  writeFileSync(join(stage, 'release.json'), `${JSON.stringify(release, null, 2)}\n`);

  const name = archiveName(version);
  const archive = join(outRoot, name);
  // -X : sans attributs propres à la machine ; -r : récursif ; -9 : compression maximale.
  run('zip', ['-X', '-r', '-9', '-q', archive, '.'], { cwd: stage });
  const bytes = readFileSync(archive);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  console.log(`✓ ${name} : ${(bytes.length / 1024 / 1024).toFixed(1)} Mo, ${assets.length} fichiers statiques, ${migrations.length} migrations`);
  console.log(`  SHA-256 ${sha256}`);

  if (unsigned) {
    console.log('! Archive non signée : aucun manifeste produit.');
    return;
  }

  const notesFile = option('notes-file');
  const highlightsFile = join(ROOT, 'src', 'lib', 'release-notes', 'data', `${version}.json`);
  const manifest = {
    version,
    publishedAt: new Date().toISOString(),
    notes: notesFile ? cleanNotes(readFileSync(resolve(ROOT, notesFile), 'utf8')) : '',
    highlights: existsSync(highlightsFile) ? JSON.parse(readFileSync(highlightsFile, 'utf8')) : null,
    archive: { name, url: archiveUrl(version), sha256, size: statSync(archive).size }
  };
  writeFileSync(join(outRoot, MANIFEST_NAME), signManifest(manifest, signingKey));
  console.log(`✓ ${MANIFEST_NAME} signé`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(`✗ ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  }
}
