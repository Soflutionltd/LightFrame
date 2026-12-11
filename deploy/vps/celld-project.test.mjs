import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { archiveConfig } from '../../scripts/release/pack.mjs';
import { celldConfig, readWranglerToml, writeCelldProject } from './celld-project.mjs';

/** wrangler.toml as shipped in the release archive. */
const releaseToml = archiveConfig(readFileSync(new URL('../../wrangler.toml', import.meta.url), 'utf8'));
const SECRET = 's'.repeat(64);
/** Top-level keys that `celld deploy` accepts (docs/cloudflare-compat.md, celld 0.6.3). */
const CELLD_KEYS = ['$schema', 'name', 'main', 'no_bundle', 'compatibility_date', 'compatibility_flags', 'durable_objects', 'migrations', 'assets', 'services', 'triggers', 'vars', 'd1_databases', 'kv_namespaces', 'queues', 'workflows', 'r2_buckets', 'worker_loaders', 'containers', 'define', 'rules'];

const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('release converted for celld', () => {
  it('keeps every binding celld provides and only keys celld accepts', () => {
    const config = celldConfig(releaseToml, SECRET);
    expect(Object.keys(config).filter((key) => !CELLD_KEYS.includes(key))).toEqual([]);
    expect(config).toMatchObject({
      main: 'worker/_worker.js',
      no_bundle: true,
      compatibility_flags: ['nodejs_compat', 'global_fetch_strictly_public'],
      assets: { directory: 'assets', binding: 'ASSETS' },
      d1_databases: [{ binding: 'AUTH_DB', migrations_dir: 'migrations' }],
      r2_buckets: [{ binding: 'MEDIA_BUCKET' }],
      durable_objects: { bindings: [{ name: 'PAGE_ROOMS', class_name: 'PageRoom' }] },
      vars: { SITE_MODE: 'true', TRUST_FORWARDED_PROTO: 'true', BETTER_AUTH_SECRET: SECRET }
    });
    const toml = readWranglerToml(releaseToml);
    expect(config.triggers.crons).toEqual(toml.sections.triggers.crons);
    expect(config.migrations).toEqual(toml.sections.migrations);
  });

  it('refuses a missing secret and a Cloudflare service celld lacks', () => {
    expect(() => celldConfig(releaseToml, 'court')).toThrow('BETTER_AUTH_SECRET');
    expect(() => celldConfig(`${releaseToml}\n[[kv_namespaces]]\nbinding = "CACHE"\n`, SECRET)).toThrow('kv_namespaces');
    expect(() => readWranglerToml('name = lightframe')).toThrow('unexpected');
  });

  it('writes the project without the Wrangler-only .assetsignore, secret file readable by its owner only', () => {
    const release = mkdtempSync(join(tmpdir(), 'lf-release-'));
    const out = join(mkdtempSync(join(tmpdir(), 'lf-celld-')), 'project');
    dirs.push(release, out);
    mkdirSync(join(release, 'worker'));
    mkdirSync(join(release, 'assets', '_app'), { recursive: true });
    mkdirSync(join(release, 'migrations'));
    writeFileSync(join(release, 'wrangler.toml'), releaseToml);
    writeFileSync(join(release, 'worker', '_worker.js'), 'export default {};');
    writeFileSync(join(release, 'assets', '.assetsignore'), '_worker.js\n');
    writeFileSync(join(release, 'assets', '_headers'), '/*\n  X-Frame-Options: DENY\n');
    writeFileSync(join(release, 'assets', '_app', 'app.js'), '');
    writeFileSync(join(release, 'migrations', '0000_auth.sql'), 'CREATE TABLE t (id INTEGER);');

    expect(writeCelldProject(release, out, SECRET).migrations).toBe(1);
    expect(existsSync(join(out, 'assets', '.assetsignore'))).toBe(false);
    expect(existsSync(join(out, 'assets', '_headers'))).toBe(true);
    expect(existsSync(join(out, 'assets', '_app', 'app.js'))).toBe(true);
    expect(statSync(join(out, 'wrangler.json')).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(join(out, 'wrangler.json'), 'utf8')).vars.BETTER_AUTH_SECRET).toBe(SECRET);

    rmSync(join(release, 'worker'), { recursive: true });
    expect(() => writeCelldProject(release, out, SECRET)).toThrow('worker/_worker.js');
  });
});
