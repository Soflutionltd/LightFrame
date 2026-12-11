#!/usr/bin/env node
/**
 * LIGHTFRAME — Installs (or reinstalls) LightFrame on your own Cloudflare account.
 *
 *   node install.mjs [--name my-site] [--location weur] [--no-update-token] [--dry-run]
 *
 * Run it from the unzipped release folder. It signs you in to Cloudflare in your browser
 * (`wrangler login`), then creates what LightFrame needs on YOUR account: a D1 database, an R2
 * bucket, the BETTER_AUTH_SECRET key, the database schema, and the Worker itself. Nothing is sent
 * anywhere else.
 *
 * Run it again from a newer release folder that holds the same wrangler.toml to update by hand:
 * it only applies the new migrations and deploys.
 *
 * One-click and automatic updates from the admin use a Cloudflare API token scoped to
 * "Workers Scripts: Edit" and "D1: Edit" on this account (stored as secret CF_UPDATE_TOKEN):
 *  - If LIGHTFRAME_UPDATE_TOKEN is set, it is saved automatically.
 *  - Else if CLOUDFLARE_API_TOKEN is set with token-creation rights, this script creates a
 *    dedicated minimal token automatically.
 *  - Else in an interactive terminal, this script prints a one-click pre-filled Cloudflare link
 *    so you can enable automatic updates right during setup (or press Enter to configure later
 *    from Admin -> Extensions).
 *
 * This file is standalone on purpose: it ships inside the release archive, without the repository.
 */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const CONFIG = join(HERE, 'wrangler.toml');
const NAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const LOCATIONS = ['weur', 'eeur', 'wnam', 'enam', 'apac', 'oc'];
const CF_API = 'https://api.cloudflare.com/client/v4';
const UPDATE_TOKEN_PERMISSIONS = JSON.stringify([
  { key: 'workers_scripts', type: 'edit' },
  { key: 'd1', type: 'edit' }
]);

/** Pre-filled Cloudflare dashboard URL with Workers Scripts:Edit + D1:Edit already selected. */
export function buildCloudflareTokenTemplateUrl(workerName) {
  const trimmed = typeof workerName === 'string' ? workerName.trim() : '';
  const name = trimmed ? `LightFrame Updates (${trimmed})` : 'LightFrame Updates';
  const params = new URLSearchParams({
    to: '/:account/api-tokens',
    permissionGroupKeys: UPDATE_TOKEN_PERMISSIONS,
    name
  });
  return `https://dash.cloudflare.com/?${params.toString()}`;
}

function findAccountPermissionGroupId(groups, namePattern) {
  const match = groups.find((group) => {
    if (!group || typeof group.id !== 'string' || typeof group.name !== 'string') return false;
    if (!namePattern.test(group.name.trim())) return false;
    if (Array.isArray(group.scopes) && group.scopes.length > 0) {
      return group.scopes.includes('com.cloudflare.api.account');
    }
    return true;
  });
  return match?.id ?? null;
}

/**
 * Attempts to create a dedicated, least-privilege Cloudflare API token (Workers Scripts:Edit +
 * D1:Edit on this account only) using an existing API token that has token-creation permissions.
 * Returns the created token secret string, or `null` if the caller token cannot create tokens.
 */
export async function provisionScopedUpdateToken({ apiToken, accountId, workerName, fetcher = fetch }) {
  const token = typeof apiToken === 'string' ? apiToken.trim() : '';
  if (!token || !accountId) return null;

  const endpoints = [
    {
      groups: `${CF_API}/accounts/${encodeURIComponent(accountId)}/tokens/permission_groups`,
      create: `${CF_API}/accounts/${encodeURIComponent(accountId)}/tokens`
    },
    {
      groups: `${CF_API}/user/tokens/permission_groups`,
      create: `${CF_API}/user/tokens`
    }
  ];

  const headers = {
    authorization: `Bearer ${token}`,
    'content-type': 'application/json'
  };

  for (const endpoint of endpoints) {
    let groupsBody;
    try {
      const groupsRes = await fetcher(endpoint.groups, { method: 'GET', headers });
      if (!groupsRes.ok) continue;
      groupsBody = await groupsRes.json();
    } catch {
      continue;
    }
    if (!groupsBody?.success || !Array.isArray(groupsBody.result)) continue;

    const workersWriteId = findAccountPermissionGroupId(groupsBody.result, /^Workers Scripts (?:Write|Edit)$/i);
    const d1WriteId = findAccountPermissionGroupId(groupsBody.result, /^D1 (?:Write|Edit)$/i);
    if (!workersWriteId || !d1WriteId) continue;

    const label = workerName ? `LightFrame Updates (${workerName})` : 'LightFrame Updates';
    try {
      const createRes = await fetcher(endpoint.create, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: label,
          policies: [
            {
              effect: 'allow',
              resources: { [`com.cloudflare.api.account.${accountId}`]: '*' },
              permission_groups: [{ id: workersWriteId }, { id: d1WriteId }]
            }
          ]
        })
      });
      if (!createRes.ok) continue;
      const created = await createRes.json();
      const value = typeof created?.result?.value === 'string' ? created.result.value.trim() : '';
      if (created?.success && value) return value;
    } catch {
      continue;
    }
  }

  return null;
}

function option(name) {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? null : (process.argv[index + 1] ?? '');
}

async function promptForUpdateToken(workerName) {
  const templateUrl = buildCloudflareTokenTemplateUrl(workerName);
  console.log('\nOne-click & automatic updates (optional, free via the LightFrame update relay):');
  console.log(`  1. Open this pre-filled Cloudflare link (Workers Scripts: Edit + D1: Edit):`);
  console.log(`     ${templateUrl}`);
  console.log('  2. Click "Continue to summary" -> "Create Token", then copy the token.');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question('  Paste the token here (or press Enter to skip): ');
    return answer.trim() || null;
  } finally {
    rl.close();
  }
}

export function buildSetupUrl(workerOrigin, setupToken) {
  const base = workerOrigin.replace(/\/+$/, '');
  const token = typeof setupToken === 'string' ? setupToken.trim() : '';
  return token ? `${base}/setup?token=${encodeURIComponent(token)}` : `${base}/setup`;
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const skipUpdateToken = process.argv.includes('--no-update-token');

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

  const setupToken = randomBytes(24).toString('base64url');
  const secrets = {
    BETTER_AUTH_SECRET: randomBytes(32).toString('base64url'),
    SETUP_TOKEN: setupToken
  };
  let updateToken = process.env.LIGHTFRAME_UPDATE_TOKEN?.trim() || null;

  if (!updateToken && !dryRun && !skipUpdateToken && process.env.CLOUDFLARE_API_TOKEN) {
    updateToken = await provisionScopedUpdateToken({
      apiToken: process.env.CLOUDFLARE_API_TOKEN,
      accountId,
      workerName: name
    });
    if (updateToken) {
      console.log('✓ Created dedicated Cloudflare update token (Workers Scripts: Edit + D1: Edit)');
    }
  }

  if (!updateToken && !dryRun && !skipUpdateToken && process.stdin.isTTY) {
    updateToken = await promptForUpdateToken(name);
  }

  if (updateToken) secrets.CF_UPDATE_TOKEN = updateToken;
  putSecrets(secrets);
  console.log(`✓ Secrets: ${Object.keys(secrets).join(', ')}`);

  wrangler(['deploy', '--message', `LightFrame v${release.version}`]);

  console.log(`
✓ LightFrame ${release.version} is installed on your account.

Next steps:
  1. Open the workers.dev address printed above with this setup link:
     /setup?token=${setupToken}
     (Create your owner account, enable 2FA, connect email/AI, and create your first site.)
  2. Keep this folder: its wrangler.toml describes your instance.
${
  updateToken
    ? '  3. One-click and automatic updates are ready in Admin -> Extensions.\n'
    : '  3. To enable one-click and automatic updates later, open Admin -> Extensions and click "Set up".\n'
}`);
}

const isDirectRun = Boolean(process.argv[1]) && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch((error) => {
    console.error(`\n✗ ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  });
}
