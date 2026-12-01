#!/usr/bin/env node
/**
 * LIGHTFRAME — Installs (or reinstalls) LightFrame on your own Cloudflare account.
 *
 *   node install.mjs [--name my-site] [--location weur] [--dry-run]
 *
 * Run it from the unzipped release folder. It signs you in to Cloudflare in your browser
 * (`wrangler login`), then creates what LightFrame needs on YOUR account: a D1 database, an R2
 * bucket, the BETTER_AUTH_SECRET key, the database schema, and the Worker itself. Nothing is sent
 * anywhere else.
 *
 * Run it again from a newer release folder that holds the same wrangler.toml to update by hand:
 * it only applies the new migrations and deploys.
 *
 * One-click and automatic updates from the admin need a Cloudflare API token with the
 * "Workers Scripts: Edit" and "D1: Edit" permissions on this account. Put it in the
 * LIGHTFRAME_UPDATE_TOKEN environment variable before running this script, or add it later:
 *   npx wrangler secret put CF_UPDATE_TOKEN
 *
 * This file is standalone on purpose: it ships inside the release archive, without the repository.
 */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const CONFIG = join(HERE, 'wrangler.toml');
const NAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const LOCATIONS = ['weur', 'eeur', 'wnam', 'enam', 'apac', 'oc'];

function option(name) {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? null : (process.argv[index + 1] ?? '');
}

const dryRun = process.argv.includes('--dry-run');

for (const file of ['wrangler.toml', 'release.json', 'worker/_worker.js', 'migrations']) {
  if (!existsSync(join(HERE, file))) {
    console.error(`✗ ${file} is missing: run this script from the unzipped release folder.`);
    process.exit(1);
  }
}
const release = JSON.parse(readFileSync(join(HERE, 'release.json'), 'utf8'));
// Same Wrangler as the one that built this release.
const WRANGLER = ['--yes', `wrangler@${release.wrangler}`];

function wrangler(args, { capture = false, mutating = true } = {}) {
  const printable = `npx wrangler ${args.join(' ')}`;
  if (dryRun && mutating) {
    console.log(`  [dry run] ${printable}`);
    return '';
  }
  const result = spawnSync('npx', [...WRANGLER, ...args], {
    cwd: HERE,
    encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit'
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`"${printable}" failed.${capture ? `\n${result.stderr || result.stdout}` : ''}`);
  return capture ? result.stdout : '';
}

function parseJson(output) {
  const start = output.search(/[[{]/);
  if (start === -1) throw new Error(`JSON expected from wrangler, got: ${output.slice(0, 200)}`);
  return JSON.parse(output.slice(start));
}

/** Signed-in account; opens the Cloudflare sign-in page when needed. */
function account() {
  let who = parseJson(wrangler(['whoami', '--json'], { capture: true, mutating: false }));
  if (!who.loggedIn) {
    wrangler(['login'], { mutating: false });
    who = parseJson(wrangler(['whoami', '--json'], { capture: true, mutating: false }));
  }
  if (!who.loggedIn) throw new Error('Not signed in to Cloudflare.');
  const wanted = process.env.CLOUDFLARE_ACCOUNT_ID;
  const found = wanted ? who.accounts.filter((entry) => entry.id === wanted) : who.accounts;
  if (found.length !== 1) {
    const list = who.accounts.map((entry) => `${entry.name} (${entry.id})`).join(', ');
    throw new Error(`Choose the account with CLOUDFLARE_ACCOUNT_ID=<id>. Accounts you can use: ${list}`);
  }
  return found[0];
}

/** Sets secrets without printing them or leaving them in the shell history. */
function putSecrets(secrets) {
  const names = Object.keys(secrets);
  if (dryRun) {
    console.log(`  [dry run] npx wrangler secret bulk <temporary file>   (${names.join(', ')})`);
    return;
  }
  const dir = mkdtempSync(join(tmpdir(), 'lightframe-'));
  const file = join(dir, 'secrets.json');
  try {
    writeFileSync(file, JSON.stringify(secrets), { mode: 0o600 });
    wrangler(['secret', 'bulk', file]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function replaceOnce(config, from, to) {
  if (!config.includes(from)) throw new Error(`wrangler.toml: expected line not found (${from}). Use an untouched release folder.`);
  return config.replace(from, to);
}

function main() {
  const major = Number(process.versions.node.split('.')[0]);
  if (major < 20) throw new Error(`Node.js 20 or newer is required (found ${process.versions.node}).`);
  let config = readFileSync(CONFIG, 'utf8');
  const installed = /^database_id = /m.test(config);

  console.log(`\nLightFrame ${release.version}${dryRun ? ' (dry run)' : ''}\n`);
  const { id: accountId, name: accountName } = account();
  console.log(`✓ Cloudflare account: ${accountName}`);

  if (installed) {
    // The folder already describes an instance: update it by hand.
    wrangler(['d1', 'migrations', 'apply', 'AUTH_DB', '--remote']);
    wrangler(['deploy', '--message', `LightFrame v${release.version}`]);
    console.log(`\n✓ Updated to ${release.version}.`);
    return;
  }

  const name = option('name') ?? 'lightframe';
  const location = option('location') ?? 'weur';
  if (!NAME_RE.test(name)) throw new Error('--name: lowercase letters, digits and dashes only (e.g. my-site).');
  if (!LOCATIONS.includes(location)) throw new Error(`--location: one of ${LOCATIONS.join(', ')}.`);
  const dbName = `${name}-db`;
  const bucket = `${name}-media`;

  // Never reuse resources that already exist: they may belong to another site.
  const databases = parseJson(wrangler(['d1', 'list', '--json'], { capture: true, mutating: false }));
  if (databases.some((db) => db.name === dbName)) throw new Error(`A D1 database named ${dbName} already exists. Pick another --name.`);
  const buckets = wrangler(['r2', 'bucket', 'list'], { capture: true, mutating: false });
  if (new RegExp(`^name:\\s+${bucket}$`, 'm').test(buckets)) throw new Error(`An R2 bucket named ${bucket} already exists. Pick another --name.`);

  wrangler(['d1', 'create', dbName, '--location', location]);
  let databaseId = '00000000-0000-0000-0000-000000000000';
  if (!dryRun) {
    const created = parseJson(wrangler(['d1', 'list', '--json'], { capture: true, mutating: false })).find((db) => db.name === dbName);
    if (!created?.uuid) throw new Error(`Database ${dbName} not found after creation.`);
    databaseId = created.uuid;
  }
  console.log(`✓ D1 database ${dbName}`);

  wrangler(['r2', 'bucket', 'create', bucket]);
  console.log(`✓ R2 bucket ${bucket}`);

  config = replaceOnce(config, 'name = "lightframe"', `name = "${name}"`);
  config = replaceOnce(config, 'database_name = "lightframe-db"', `database_name = "${dbName}"\ndatabase_id = "${databaseId}"`);
  config = replaceOnce(config, 'bucket_name = "lightframe-media"', `bucket_name = "${bucket}"`);
  // Read by the admin to update this very Worker through the Cloudflare API.
  config = replaceOnce(config, 'MEDIA_PUBLIC_URL = "/r2"', `MEDIA_PUBLIC_URL = "/r2"\nWORKER_NAME = "${name}"\nCF_ACCOUNT_ID = "${accountId}"`);
  if (dryRun) console.log('  [dry run] wrangler.toml updated with the new resources');
  else writeFileSync(CONFIG, config);

  wrangler(['d1', 'migrations', 'apply', 'AUTH_DB', '--remote']);
  console.log(`✓ Database schema (${release.migrations.length} migrations)`);

  const secrets = { BETTER_AUTH_SECRET: randomBytes(32).toString('base64url') };
  const updateToken = process.env.LIGHTFRAME_UPDATE_TOKEN?.trim();
  if (updateToken) secrets.CF_UPDATE_TOKEN = updateToken;
  putSecrets(secrets);
  console.log(`✓ Secrets: ${Object.keys(secrets).join(', ')}`);

  wrangler(['deploy', '--message', `LightFrame v${release.version}`]);

  console.log(`
✓ LightFrame ${release.version} is installed on your account.

Next steps:
  1. Open the workers.dev address printed above and add /setup: create your admin account and your site.
  2. Keep this folder: its wrangler.toml describes your instance.
${updateToken ? '' : '  3. Updates from the admin are off until you add an API token (see INSTALL.md, "Updates").\n'}`);
}

try {
  main();
} catch (error) {
  console.error(`\n✗ ${error instanceof Error ? error.message : error}`);
  process.exit(1);
}
