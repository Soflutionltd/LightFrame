/**
 * LIGHTFRAME — Vagues d'une mise à jour de flotte.
 *
 * Une version publiée ne part d'elle-même que vers la vague 0 (recette, démo). Chaque vague
 * suivante est ouverte à la main, depuis le bouton « Run workflow » de « Fleet update » (champ
 * « vague »). Les vagues ouvertes sont notées dans instances/rollout.json, pour que le passage
 * de nuit ne rattrape que les sites des vagues déjà ouvertes.
 *
 * instances/rollout.json : { "version": "vX.Y.Z", "wave": N } — vagues 0 à N ouvertes pour cette
 * version. Pour toute autre version, seule la vague 0 est ouverte.
 */

import { existsSync, readFileSync } from 'node:fs';

export const EMPTY_ROLLOUT = { version: null, wave: 0 };

/** Lit instances/rollout.json ; absent = aucune vague ouverte au-delà de la vague 0. */
export function readRollout(file) {
  if (!existsSync(file)) return EMPTY_ROLLOUT;
  try {
    return parseRollout(JSON.parse(readFileSync(file, 'utf8')));
  } catch (error) {
    throw new Error(`instances/rollout.json illisible (${error instanceof Error ? error.message : error}) : corrigez-le avant toute mise à jour.`);
  }
}

/**
 * État lu dans le dépôt ; absent ou de forme inattendue, seule la vague 0 reste ouverte. Un fichier
 * qui n'est pas du JSON arrête le plan (voir readRollout) : mieux vaut ne rien déployer que deviner.
 */
export function parseRollout(value) {
  if (!value || typeof value !== 'object') return EMPTY_ROLLOUT;
  const { version, wave } = value;
  if (typeof version !== 'string' || !Number.isInteger(wave) || wave < 0) return EMPTY_ROLLOUT;
  return { version, wave };
}

/** Numéro de vague saisi dans le workflow : entier positif, ou null si le champ est vide. */
export function parseWaveInput(input, maxWave) {
  const text = String(input ?? '').trim();
  if (!text) return null;
  const wave = Number(text);
  if (!Number.isInteger(wave) || wave < 1) throw new Error(`Vague invalide : « ${text} » (attendu un entier à partir de 1).`);
  if (wave > maxWave) throw new Error(`Vague ${wave} inconnue : la flotte s'arrête à la vague ${maxWave}.`);
  return wave;
}

/** Étiquette sous sa forme publiée (« vX.Y.Z »), que la version ait été saisie avec ou sans « v ». */
export const normalizeTag = (tag) => `v${String(tag).trim().replace(/^v/, '')}`;

/** Dernière vague ouverte pour la version visée. */
export function openWave(rollout, tag) {
  return rollout.version !== null && normalizeTag(rollout.version) === normalizeTag(tag) ? rollout.wave : 0;
}

/** État après l'ouverture d'une vague : jamais en arrière pour une même version. */
export function withOpenedWave(rollout, tag, wave) {
  return { version: normalizeTag(tag), wave: Math.max(openWave(rollout, tag), wave) };
}
