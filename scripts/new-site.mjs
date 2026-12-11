#!/usr/bin/env node
/**
 * LIGHTFRAME — Ajoute un nouveau site à la flotte.
 *
 *   node scripts/new-site.mjs <slug> [options]
 *
 * Options :
 *   --name "Nom du site"      libellé dans la flotte et le registre
 *   --inquiry-to email        destinataire des demandes du site
 *   --resend-from "Nom <a@b>" expéditeur des emails
 *   --location weur           région de la base D1 (weur par défaut)
 *   --wave 2                  vague de mise à jour (0 = démo, 1 = premiers clients, 2 = reste)
 *   --recette                 instance de recette : reçoit n'importe quelle branche avant sa publication (une seule par flotte)
 *   --split                   site découpé en trois Workers (<slug>-web, <slug>-pages, <slug>) : voir scripts/fleet/split.mjs
 *   --dry-run                 affiche les étapes sans rien créer
 *
 * Variables d'environnement optionnelles : RESEND_API_KEY, PAGESPEED_API_KEY (clé Google
 * commune de la flotte, sinon posée au premier passage de « Fleet update »).
 *
 * Crée, dans le compte Cloudflare connecté à wrangler : une base D1, un bucket
 * R2, la config instances/<slug>/wrangler.toml, le schéma complet et les
 * secrets ; ajoute le site à instances/fleet.json (mises à jour de flotte) et
 * au registre de déploiement (~/.cf-orchestrator/projects.json) s'il existe.
 * Aucun code n'est déployé.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gatewayWorkerName } from './fleet/split.mjs';
import { generateSecret, parseJsonOutput, putSecrets, wrangler } from './lib/instance.mjs';

const LIGHTFRAME_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FLEET_FILE = join(LIGHTFRAME_DIR, 'instances', 'fleet.json');
const REGISTRY = join(homedir(), '.cf-orchestrator', 'projects.json');
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const LOCATIONS = ['wnam', 'enam', 'weur', 'eeur', 'apac', 'oc'];

function parseArgs(argv) {
  const options = { dryRun: false, location: 'weur', wave: 2 };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      const value = argv[++i];
      if (value === undefined || value.startsWith('--')) throw new Error(`Valeur manquante pour ${arg}`);
      return value;
    };
    if (arg === '--dry-run') options.dryRun = true;
    else if (arg === '--recette') options.recette = true;
    else if (arg === '--split') options.split = true;
    else if (arg === '--name') options.name = next();
    else if (arg === '--inquiry-to') options.inquiryTo = next();
    else if (arg === '--resend-from') options.resendFrom = next();
    else if (arg === '--location') options.location = next();
    else if (arg === '--wave') options.wave = Number(next());
    else if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg.startsWith('--')) throw new Error(`Option inconnue : ${arg}`);
    else positional.push(arg);
  }
  options.slug = positional[0];
  return options;
}

function usage() {
  const header = readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0];
  console.log(header.replace(/^#!.*\n/, '').replace(/^\/\*\*|^ \* ?/gm, '').trim());
}

function readJson(file) {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
}

function writeJson(file, value) {
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function instanceConfig({ slug, name, databaseId }) {
  return `# LIGHTFRAME — Instance « ${name} » de la flotte
# Générée par scripts/new-site.mjs. Chemins relatifs à ce fichier : le code
# est celui du build de LightFrame (../../).
name = "${slug}"
main = "../../.svelte-kit/cloudflare/_worker.js"
compatibility_date = "2025-01-01"
compatibility_flags = ["nodejs_compat", "global_fetch_strictly_public"]

[assets]
directory = "../../.svelte-kit/cloudflare"
binding = "ASSETS"

# \`wrangler deploy\` échoue tant que ces secrets ne sont pas posés sur le Worker.
[secrets]
required = ["BETTER_AUTH_SECRET"]

[[d1_databases]]
binding = "AUTH_DB"
database_name = "${slug}-db"
database_id = "${databaseId}"
migrations_dir = "../../migrations"

# Édition à plusieurs : une salle (Durable Object) par page ouverte.
[[durable_objects.bindings]]
name = "PAGE_ROOMS"
class_name = "PageRoom"

[[migrations]]
tag = "v1-page-rooms"
new_sqlite_classes = ["PageRoom"]

[[r2_buckets]]
binding = "MEDIA_BUCKET"
bucket_name = "${slug}-media"

[ai]
binding = "AI"

# Navigateur côté Cloudflare : captures d'écran d'un brouillon pour les assistants IA (page_preview).
[browser]
binding = "BROWSER"

# Service central de mise à jour (doit être déployé avant ce site).
[[services]]
binding = "UPDATER"
service = "lightframe-updater"

# Chaque minute, seulement s'il y a du travail : publications programmées à la minute près ;
# toutes les 5 minutes : analyses de vitesse ; une fois par heure (à :15) : sécurité, sauvegardes, traductions.
[triggers]
crons = ["* * * * *"]

# Journaux Workers : une ligne par appel, avec adresse, durée et temps de calcul (tableau de bord,
# Workers & Pages > ce Worker > Observability). Conservés quelques jours, dans les quotas inclus du compte.
[observability]
enabled = true
head_sampling_rate = 1

[vars]
MEDIA_PUBLIC_URL = "/r2"
# Sert le premier site créé à la racine ; tant qu'il n'existe pas, / mène à /setup.
SITE_MODE = "true"
INSTANCE_SLUG = "${slug}"
`;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) return usage();

  const { slug, dryRun } = options;
  if (!slug || !SLUG_RE.test(slug)) {
    throw new Error('Slug invalide : minuscules, chiffres et tirets (ex. la-villa-calvi).');
  }
  // Noms réservés aux Workers d'un site découpé : « exemple-web » ne doit jamais être un site à part.
  if (/-(?:web|pages)$/.test(slug)) {
    throw new Error('Slug invalide : « -web » et « -pages » en fin de nom sont réservés aux Workers des sites découpés.');
  }
  if (!LOCATIONS.includes(options.location)) {
    throw new Error(`Région D1 inconnue : ${options.location} (${LOCATIONS.join(', ')})`);
  }
  if (!Number.isInteger(options.wave) || options.wave < 0) {
    throw new Error('--wave attend un entier positif ou nul.');
  }

  const name = options.name ?? slug;
  const dbName = `${slug}-db`;
  const bucket = `${slug}-media`;
  const instanceDir = join(LIGHTFRAME_DIR, 'instances', slug);
  const configPath = join(instanceDir, 'wrangler.toml');

  const fleet = readJson(FLEET_FILE);
  if (!fleet) throw new Error(`Liste de la flotte introuvable : ${FLEET_FILE}`);

  console.log(`\nNouveau site LightFrame « ${name} »${dryRun ? ' — simulation' : ''}\n`);

  // 1. Rien ne doit déjà porter ce nom : on ne réutilise jamais les ressources d'un autre site.
  if (existsSync(instanceDir)) throw new Error(`Le dossier existe déjà : ${instanceDir}`);
  if (fleet.sites.some((site) => site.slug === slug)) throw new Error(`Déjà dans la flotte : ${slug}`);

  const registry = readJson(REGISTRY);
  if (registry) {
    const clash = Object.entries(registry.projects ?? {}).find(
      ([key, project]) => key === slug || project.cf_project_name === slug
    );
    if (clash) throw new Error(`Déjà inscrit au registre de déploiement : ${clash[0]}`);
  }

  const databases = parseJsonOutput(wrangler(['d1', 'list', '--json'], { capture: true }));
  if (databases.some((db) => db.name === dbName)) throw new Error(`La base D1 existe déjà : ${dbName}`);

  const buckets = wrangler(['r2', 'bucket', 'list'], { capture: true });
  if (new RegExp(`^name:\\s+${bucket}$`, 'm').test(buckets)) {
    throw new Error(`Le bucket R2 existe déjà : ${bucket}`);
  }
  console.log('✓ Aucun conflit de nom (dossier, flotte, registre, D1, R2)');

  // 2. Ressources Cloudflare.
  wrangler(['d1', 'create', dbName, '--location', options.location], { dryRun });
  let databaseId = '00000000-0000-0000-0000-000000000000';
  if (!dryRun) {
    const created = parseJsonOutput(wrangler(['d1', 'list', '--json'], { capture: true })).find(
      (db) => db.name === dbName
    );
    if (!created?.uuid) throw new Error(`Base ${dbName} introuvable après création.`);
    databaseId = created.uuid;
  }
  console.log(`✓ Base D1 ${dbName}`);

  wrangler(['r2', 'bucket', 'create', bucket], { dryRun });
  console.log(`✓ Bucket R2 ${bucket}`);

  // 3. Config de l'instance.
  const config = instanceConfig({ slug, name, databaseId });
  if (dryRun) {
    console.log(`  [simulation] écriture de ${configPath} :\n`);
    console.log(config.replace(/^/gm, '    '));
  } else {
    mkdirSync(instanceDir, { recursive: true });
    writeFileSync(configPath, config);
  }
  console.log(`✓ Config ${configPath}`);

  // 4. Schéma complet (comptes + contenu), suivi dans d1_migrations.
  wrangler(['d1', 'migrations', 'apply', 'AUTH_DB', '--remote'], { cwd: instanceDir, dryRun });
  console.log('✓ Schéma appliqué');

  // 5. Secrets : posés avant tout déploiement, ce qui crée le Worker vide.
  const secrets = { BETTER_AUTH_SECRET: generateSecret() };
  if (process.env.RESEND_API_KEY) secrets.RESEND_API_KEY = process.env.RESEND_API_KEY;
  const pageSpeedKey = process.env.PAGESPEED_API_KEY?.trim();
  if (pageSpeedKey) secrets.PAGESPEED_API_KEY = pageSpeedKey;
  if (options.inquiryTo) secrets.INQUIRY_TO = options.inquiryTo;
  if (options.resendFrom) secrets.RESEND_FROM = options.resendFrom;
  putSecrets(secrets, { cwd: instanceDir, dryRun });
  console.log(`✓ Secrets : ${Object.keys(secrets).join(', ')}`);

  // 6. Flotte : le site reçoit désormais les mises à jour.
  const entry = {
    slug,
    name,
    config: `instances/${slug}/wrangler.toml`,
    // Site découpé : les visiteurs passent par l'aiguillage, seul à avoir une adresse publique.
    url: `https://${options.split ? gatewayWorkerName(slug) : slug}.${fleet.workersSubdomain}.workers.dev`,
    wave: options.wave,
    check: ['/'],
    ...(options.recette ? { recette: true } : {}),
    ...(options.split ? { split: true } : {})
  };
  if (options.recette && fleet.sites.some((site) => site.recette === true)) {
    throw new Error('La flotte a déjà une instance de recette.');
  }
  if (dryRun) {
    console.log(`  [simulation] ajout à instances/fleet.json :\n${JSON.stringify(entry, null, 2).replace(/^/gm, '    ')}`);
  } else {
    fleet.sites.push(entry);
    writeJson(FLEET_FILE, fleet);
  }
  console.log('✓ Ajouté à la flotte');

  // 7. Registre de déploiement manuel.
  const project = {
    type: 'workers',
    cwd: instanceDir,
    build_cmd: `cd ${JSON.stringify(LIGHTFRAME_DIR)} && npm run build`,
    cf_project_name: slug,
    notes: `Instance LightFrame « ${name} » de la flotte (instances/${slug}). D1 ${dbName} + R2 ${bucket}, SITE_MODE. Migrations D1 à appliquer à part.`
  };
  if (options.split) {
    // cf-orchestrator ne déploie qu'un Worker : il mettrait l'application à une version que les pages
    // n'ont pas. Un site découpé ne s'installe que par les workflows « Fleet update » et « Recette ».
    console.log('! Site découpé : non inscrit au registre de déploiement (un seul Worker par projet).');
  } else if (!registry) {
    console.log(`! Registre absent (${REGISTRY}) : instance non inscrite.`);
  } else if (dryRun) {
    console.log(`  [simulation] ajout au registre, clé « ${slug} »`);
  } else {
    registry.projects[slug] = project;
    writeJson(REGISTRY, registry);
    console.log(`✓ Inscrite au registre sous « ${slug} »`);
  }

  console.log(`
Étapes suivantes :
  1. Commiter instances/${slug}/ et instances/fleet.json.
  2. Mettre en ligne le site « ${slug} » (première installation${options.split ? ', par « Fleet update » avec sites = ' + slug : ''}).
  3. Ouvrir ${entry.url}/setup : création du compte admin et du site.
  4. Brancher le nom de domaine du client sur le Worker « ${options.split ? gatewayWorkerName(slug) : slug} », puis mettre à jour l'url dans instances/fleet.json.
${secrets.RESEND_API_KEY ? '' : '\n  Emails désactivés : RESEND_API_KEY non fournie (npx wrangler secret put RESEND_API_KEY).'}`);
}

try {
  main();
} catch (error) {
  console.error(`\n✗ ${error instanceof Error ? error.message : error}`);
  process.exit(1);
}
