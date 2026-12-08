#!/usr/bin/env node
/**
 * LIGHTFRAME — Pose une nouvelle BETTER_AUTH_SECRET sur une instance et
 * rechiffre les secrets 2FA existants, pour que personne ne perde sa double
 * authentification.
 *
 *   node scripts/rotate-auth-secret.mjs <dossier-instance> [--dry-run]
 *
 * <dossier-instance> contient le wrangler.toml du Worker (ex. instances/mon-site,
 * ou . pour l'instance produit). Ancienne clé : variable OLD_BETTER_AUTH_SECRET,
 * sinon la clé par défaut de Better Auth (instances qui n'en avaient jamais posé).
 *
 * Ordre volontaire : la nouvelle clé est posée d'abord, les données ensuite.
 * Si la réécriture échoue, les données restent sous l'ancienne clé : relancer
 * le script suffit. Les sessions ouvertes sont invalidées (reconnexion requise).
 */
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto';
import { generateSecret, putSecrets, queryRemote, sqlString, wrangler } from './lib/instance.mjs';

// Valeur utilisée par Better Auth 1.6 quand aucune clé n'est configurée.
const BETTER_AUTH_DEFAULT_SECRET = 'better-auth-secret-12345678901234567890';

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const target = args.find((arg) => !arg.startsWith('--'));
  if (!target) throw new Error('Usage : node scripts/rotate-auth-secret.mjs <dossier-instance> [--dry-run]');

  const cwd = resolve(target);
  if (!existsSync(join(cwd, 'wrangler.toml'))) throw new Error(`Aucun wrangler.toml dans ${cwd}`);

  const oldSecret = process.env.OLD_BETTER_AUTH_SECRET || BETTER_AUTH_DEFAULT_SECRET;
  const newSecret = generateSecret();

  const rows = queryRemote('SELECT id, secret, backupCodes FROM twoFactor', { cwd });
  let authRows = [];
  try {
    authRows = queryRemote('SELECT id, secret FROM totp_authenticators', { cwd });
  } catch {
    // Ancienne instance sans migration 0058 : seule la table `twoFactor` est présente.
  }
  console.log(`${rows.length} configuration(s) 2FA et ${authRows.length} application(s) TOTP à rechiffrer.`);

  // Tout est déchiffré avant la moindre écriture : une seule ligne illisible arrête tout.
  const updates = [];
  const reencrypt = async (value, label) => {
    if (value == null || value === '') return value;
    try {
      const plain = await symmetricDecrypt({ key: oldSecret, data: value });
      return symmetricEncrypt({ key: newSecret, data: plain });
    } catch {
      throw new Error(`${label} illisible avec l'ancienne clé. Déjà rechiffrée ? Fournir OLD_BETTER_AUTH_SECRET.`);
    }
  };
  for (const row of rows) {
    const secret = await reencrypt(row.secret, `2FA ${row.id}`);
    const backupCodes = await reencrypt(row.backupCodes, `2FA ${row.id}`);
    updates.push(
      `UPDATE twoFactor SET secret = ${secret == null ? 'NULL' : sqlString(secret)}, ` +
        `backupCodes = ${backupCodes == null ? 'NULL' : sqlString(backupCodes)} WHERE id = ${sqlString(row.id)};`
    );
  }
  for (const row of authRows) {
    const secret = await reencrypt(row.secret, `TOTP ${row.id}`);
    updates.push(`UPDATE totp_authenticators SET secret = ${sqlString(secret)} WHERE id = ${sqlString(row.id)};`);
  }

  if (dryRun) {
    console.log(`[simulation] nouvelle clé posée sur le Worker, puis ${updates.length} ligne(s) réécrite(s).`);
    return;
  }

  putSecrets({ BETTER_AUTH_SECRET: newSecret }, { cwd });
  console.log('✓ Nouvelle BETTER_AUTH_SECRET posée sur le Worker');

  if (updates.length > 0) {
    const dir = mkdtempSync(join(tmpdir(), 'lf-2fa-'));
    const file = join(dir, 'reencrypt.sql');
    try {
      writeFileSync(file, updates.join('\n'), { mode: 0o600 });
      wrangler(['d1', 'execute', 'AUTH_DB', '--remote', '--file', file], { cwd });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    console.log(`✓ ${updates.length} configuration(s) 2FA rechiffrée(s)`);
  }

  console.log('Les sessions ouvertes sont invalidées : reconnexion requise.');
}

main().catch((error) => {
  console.error(`\n✗ ${error instanceof Error ? error.message : error}`);
  process.exit(1);
});
