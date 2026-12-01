import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ManifestError, RELEASE_PUBLIC_KEY, archiveName, archiveUrl, verifyManifest } from '../../src/lib/release/manifest.js';
import { durableObjectTags } from '../../src/lib/release/notes.js';
import { archiveConfig, assetEntries, assetsConfig, signManifest } from './pack.mjs';

const neutral = readFileSync(new URL('../../wrangler.toml', import.meta.url), 'utf8');

function keyPair() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return {
    pem: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    publicKey: publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64')
  };
}

function manifest(overrides = {}) {
  return {
    version: '1.6.0',
    publishedAt: '2026-12-01T10:00:00.000Z',
    notes: 'Notes',
    highlights: null,
    archive: { name: archiveName('1.6.0'), url: archiveUrl('1.6.0'), sha256: 'a'.repeat(64), size: 1234 },
    ...overrides
  };
}

describe('configuration de l’archive', () => {
  it('part de la configuration neutre de la racine, sans identifiant de compte', () => {
    const config = archiveConfig(neutral);
    expect(config).toContain('main = "worker/_worker.js"');
    expect(config).toContain('no_bundle = true');
    expect(config).toContain('directory = "assets"');
    expect(config).not.toMatch(/^[^#\n]*(database_id|UPDATER|INSTANCE_SLUG)/m);
  });

  it('refuse une configuration qui porte un identifiant de l’éditeur', () => {
    expect(() => archiveConfig(`${neutral}\ndatabase_id = "9cd343d2"\n`)).toThrow(/database_id/);
    expect(() => archiveConfig(`${neutral}\n[[services]]\nbinding = "UPDATER"\n`)).toThrow(/UPDATER/);
  });

  it('relève les étiquettes de migration des Durable Objects', () => {
    expect(durableObjectTags(neutral)).toEqual(['v1-page-rooms']);
  });
});

describe('fichiers statiques', () => {
  let dir;
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function output(files) {
    dir = mkdtempSync(join(tmpdir(), 'lf-pack-'));
    for (const [file, content] of Object.entries(files)) {
      mkdirSync(join(dir, file, '..'), { recursive: true });
      writeFileSync(join(dir, file), content);
    }
    return dir;
  }

  it('ne liste que les fichiers servis, avec empreinte et type', () => {
    const out = output({
      '.assetsignore': '_worker.js\n_headers\n',
      '_worker.js': 'code',
      '_headers': '/_app/*\n  Cache-Control: no-cache\n',
      '_app/version.json': '{}'
    });
    const entries = assetEntries(out);
    expect(entries).toEqual([{ path: '/_app/version.json', size: 2, hash: expect.stringMatching(/^[0-9a-f]{32}$/), type: 'application/json' }]);
    expect(assetsConfig(out)).toEqual({ _headers: '/_app/*\n  Cache-Control: no-cache\n' });
  });

  it('s’arrête sur un type de fichier inconnu', () => {
    expect(() => assetEntries(output({ '.assetsignore': '', 'image.heic': 'x' }))).toThrow(/\.heic/);
  });
});

describe('manifeste signé', () => {
  it('est accepté avec la bonne clé', async () => {
    const { pem, publicKey } = keyPair();
    expect(await verifyManifest(signManifest(manifest(), pem), publicKey)).toMatchObject({ version: '1.6.0' });
  });

  it('est refusé si le contenu a changé après signature', async () => {
    const { pem, publicKey } = keyPair();
    const envelope = JSON.parse(signManifest(manifest(), pem));
    envelope.payload = envelope.payload.replace('1.6.0', '9.9.9');
    await expect(verifyManifest(JSON.stringify(envelope), publicKey)).rejects.toMatchObject({ code: 'signature' });
  });

  it('est refusé s’il est signé par une autre clé', async () => {
    await expect(verifyManifest(signManifest(manifest(), keyPair().pem))).rejects.toBeInstanceOf(ManifestError);
  });

  it('est refusé si l’archive ne vient pas du dépôt des versions', async () => {
    const { pem, publicKey } = keyPair();
    const elsewhere = manifest({ archive: { name: archiveName('1.6.0'), url: 'https://example.com/lightframe-v1.6.0.zip', sha256: 'a'.repeat(64), size: 1 } });
    await expect(verifyManifest(signManifest(elsewhere, pem), publicKey)).rejects.toMatchObject({ code: 'archive' });
  });

  it('est refusé sans enveloppe ou sans empreinte', async () => {
    const { pem, publicKey } = keyPair();
    await expect(verifyManifest('{}', publicKey)).rejects.toMatchObject({ code: 'format' });
    const noHash = manifest({ archive: { name: archiveName('1.6.0'), url: archiveUrl('1.6.0'), sha256: 'abc', size: 1 } });
    await expect(verifyManifest(signManifest(noHash, pem), publicKey)).rejects.toMatchObject({ code: 'format' });
  });

  it('embarque une clé publique de 32 octets', () => {
    expect(Buffer.from(RELEASE_PUBLIC_KEY, 'base64')).toHaveLength(32);
  });
});
