#!/usr/bin/env node
/**
 * LIGHTFRAME — Turns a release folder into a celld project.
 *
 *   BETTER_AUTH_SECRET=… node vps/celld-project.mjs <release-folder> <output-folder>
 *
 * celld (https://github.com/denoland/celld) runs Cloudflare Workers on your own server. It reads
 * `wrangler.json`, not `wrangler.toml`, refuses the keys it does not support and has neither
 * Workers AI nor Browser Rendering: LightFrame works without them (AI goes through your own
 * OpenAI or Google key). celld has no secret store, so the secret goes into `vars`.
 *
 * No dependency: this runs inside the server image, next to the release files.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Bindings that celld provides. Any other binding of wrangler.toml stops the conversion. */
const SUPPORTED_BINDINGS = ['assets', 'd1_databases', 'r2_buckets', 'durable_objects.bindings'];
/** Optional Cloudflare services that LightFrame does without on celld. */
const DROPPED_SECTIONS = ['ai', 'browser'];

/**
 * Reads the few parts of LightFrame's wrangler.toml that the conversion needs. Not a TOML parser:
 * it only accepts the shapes the release file uses, and fails on anything else.
 * @param {string} toml
 */
export function readWranglerToml(toml) {
  const config = { top: {}, sections: {} };
  let current = config.top;
  for (const raw of toml.split(/\r?\n/)) {
    const line = raw.replace(/\s+#.*$/, '').trim();
    if (!line || line.startsWith('#')) continue;
    const table = /^\[\[([\w.]+)\]\]$/.exec(line) ?? /^\[([\w.]+)\]$/.exec(line);
    if (table) {
      const name = table[1];
      const entry = {};
      if (line.startsWith('[[')) (config.sections[name] ??= []).push(entry);
      else config.sections[name] = entry;
      current = entry;
      continue;
    }
    const pair = /^([\w-]+)\s*=\s*(.+)$/.exec(line);
    if (!pair) throw new Error(`wrangler.toml: unexpected line « ${raw.trim()} »`);
    try {
      current[pair[1]] = JSON.parse(pair[2]);
    } catch {
      throw new Error(`wrangler.toml: unexpected value « ${raw.trim()} »`);
    }
  }
  return config;
}

/**
 * celld configuration of a LightFrame release.
 * @param {string} toml content of the release wrangler.toml
 * @param {string} secret BETTER_AUTH_SECRET
 */
export function celldConfig(toml, secret) {
  if (typeof secret !== 'string' || secret.length < 32) {
    throw new Error('BETTER_AUTH_SECRET is missing or shorter than 32 characters.');
  }
  const { top, sections } = readWranglerToml(toml);
  const unknown = Object.keys(sections).filter(
    (name) => !SUPPORTED_BINDINGS.includes(name) && !DROPPED_SECTIONS.includes(name) && !['triggers', 'vars', 'secrets', 'migrations'].includes(name)
  );
  if (unknown.length > 0) throw new Error(`wrangler.toml: section not supported on celld (${unknown.join(', ')}).`);

  const database = sections.d1_databases?.[0];
  if (!database || sections.d1_databases.length !== 1) throw new Error('wrangler.toml: exactly one D1 database expected.');

  return {
    name: top.name,
    main: 'worker/_worker.js',
    // The release Worker is already bundled.
    no_bundle: true,
    compatibility_date: top.compatibility_date,
    compatibility_flags: top.compatibility_flags ?? [],
    assets: { directory: 'assets', binding: sections.assets?.binding ?? 'ASSETS' },
    d1_databases: [{ binding: database.binding, database_name: database.database_name, migrations_dir: 'migrations' }],
    r2_buckets: (sections.r2_buckets ?? []).map(({ binding, bucket_name }) => ({ binding, bucket_name })),
    durable_objects: { bindings: sections['durable_objects.bindings'] ?? [] },
    migrations: sections.migrations ?? [],
    triggers: { crons: sections.triggers?.crons ?? [] },
    // Caddy ends HTTPS in front of celld: the Worker takes the scheme from X-Forwarded-Proto.
    vars: { ...(sections.vars ?? {}), TRUST_FORWARDED_PROTO: 'true', BETTER_AUTH_SECRET: secret }
  };
}

/**
 * Writes the celld project: Worker, static files (without the Wrangler-only `.assetsignore`, which
 * celld refuses), D1 migrations and wrangler.json.
 * @param {string} releaseDir @param {string} outDir @param {string} secret
 */
export function writeCelldProject(releaseDir, outDir, secret) {
  for (const required of ['wrangler.toml', 'worker/_worker.js', 'assets', 'migrations']) {
    if (!existsSync(join(releaseDir, required))) throw new Error(`Release folder incomplete: ${required} is missing in ${releaseDir}.`);
  }
  const config = celldConfig(readFileSync(join(releaseDir, 'wrangler.toml'), 'utf8'), secret);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(join(outDir, 'worker'), { recursive: true });
  cpSync(join(releaseDir, 'worker', '_worker.js'), join(outDir, 'worker', '_worker.js'));
  cpSync(join(releaseDir, 'assets'), join(outDir, 'assets'), {
    recursive: true,
    filter: (path) => !path.endsWith('/.assetsignore')
  });
  cpSync(join(releaseDir, 'migrations'), join(outDir, 'migrations'), { recursive: true });
  writeFileSync(join(outDir, 'wrangler.json'), `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  return { config, migrations: readdirSync(join(outDir, 'migrations')).filter((file) => file.endsWith('.sql')).length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [releaseDir, outDir] = process.argv.slice(2);
  if (!releaseDir || !outDir) {
    console.error('Usage: BETTER_AUTH_SECRET=… node celld-project.mjs <release-folder> <output-folder>');
    process.exit(2);
  }
  const { migrations } = writeCelldProject(resolve(releaseDir), resolve(outDir), process.env.BETTER_AUTH_SECRET ?? '');
  console.log(`celld project ready in ${outDir} (${migrations} D1 migrations).`);
}
