import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { errorVerdict, workerErrors } from './observe.mjs';
import { totp } from './totp.mjs';
import { openWave, parseRollout, parseWaveInput, readRollout, withOpenedWave } from './waves.mjs';

describe('surveillance après mise à jour', () => {
  it('ne juge pas un site qui a reçu trop peu de visites', () => {
    expect(errorVerdict({ requests: 5, errors: 5 })).toBeNull();
  });

  it('retire une version au-delà de 5 % d’erreurs, pas en dessous', () => {
    expect(errorVerdict({ requests: 200, errors: 10 })).toBeNull();
    expect(errorVerdict({ requests: 200, errors: 30 })).toBe('30 erreurs sur 200 requêtes (15 %, seuil 5 %)');
  });

  it('additionne les lignes rendues par Cloudflare', async () => {
    const fetcher = async () =>
      Response.json({
        data: { viewer: { accounts: [{ workersInvocationsAdaptive: [{ sum: { requests: 40, errors: 1 } }, { sum: { requests: 60, errors: 2 } }] }] } }
      });
    expect(await workerErrors({ accountId: 'a', token: 't', script: 's', since: new Date(0), fetcher })).toEqual({ requests: 100, errors: 3 });
  });

  it('échoue clairement quand le jeton ne peut pas lire les statistiques', async () => {
    const fetcher = async () => Response.json({ data: null, errors: [{ message: 'not authorized' }] });
    await expect(workerErrors({ accountId: 'a', token: 't', script: 's', since: new Date(0), fetcher })).rejects.toThrow(/Account Analytics/);
  });
});

describe('vagues', () => {
  it('n’ouvre que la vague 0 pour une version dont aucune vague n’a été ouverte', () => {
    expect(openWave(parseRollout(null), 'v1.6.0')).toBe(0);
    expect(openWave(parseRollout({ version: 'v1.5.0', wave: 3 }), 'v1.6.0')).toBe(0);
    expect(openWave(parseRollout({ version: 'v1.6.0', wave: 2 }), 'v1.6.0')).toBe(2);
  });

  it('ignore un fichier d’état mal formé', () => {
    expect(openWave(parseRollout({ version: 'v1.6.0', wave: 'toutes' }), 'v1.6.0')).toBe(0);
    expect(openWave(parseRollout({ version: 'v1.6.0', wave: -1 }), 'v1.6.0')).toBe(0);
  });

  it('ouvre une vague sans jamais revenir en arrière, et repart de zéro pour une nouvelle version', () => {
    expect(withOpenedWave({ version: 'v1.6.0', wave: 2 }, 'v1.6.0', 1)).toEqual({ version: 'v1.6.0', wave: 2 });
    expect(withOpenedWave({ version: 'v1.6.0', wave: 1 }, 'v1.6.0', 2)).toEqual({ version: 'v1.6.0', wave: 2 });
    expect(withOpenedWave({ version: 'v1.6.0', wave: 3 }, 'v1.6.1', 1)).toEqual({ version: 'v1.6.1', wave: 1 });
  });

  it('reconnaît une version saisie sans « v »', () => {
    expect(withOpenedWave({ version: null, wave: 0 }, '1.6.0', 1)).toEqual({ version: 'v1.6.0', wave: 1 });
    expect(openWave({ version: 'v1.6.0', wave: 1 }, '1.6.0')).toBe(1);
  });

  it('arrête tout sur un fichier d’état qui n’est pas du JSON, et accepte son absence', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rollout-'));
    expect(readRollout(join(dir, 'absent.json'))).toEqual({ version: null, wave: 0 });
    writeFileSync(join(dir, 'rollout.json'), '{ pas du json');
    expect(() => readRollout(join(dir, 'rollout.json'))).toThrow(/illisible/);
  });

  it('lit le numéro saisi et refuse une vague qui n’existe pas', () => {
    expect(parseWaveInput('', 2)).toBeNull();
    expect(parseWaveInput(' 2 ', 2)).toBe(2);
    expect(() => parseWaveInput('0', 2)).toThrow(/Vague invalide/);
    expect(() => parseWaveInput('deux', 2)).toThrow(/Vague invalide/);
    expect(() => parseWaveInput('3', 2)).toThrow(/vague 2/);
  });
});

describe('code de double authentification', () => {
  it('suit les valeurs de référence de la RFC 6238', () => {
    // Secret ASCII « 12345678901234567890 » en base32 ; codes à 8 chiffres de la RFC, tronqués à 6.
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    expect(totp(secret, 59_000)).toBe('287082');
    expect(totp(secret, 1_111_111_109_000)).toBe('081804');
  });

  it('refuse un secret qui n’est pas en base32', () => {
    expect(() => totp('pas-du-base32!')).toThrow(/base32/);
  });
});
