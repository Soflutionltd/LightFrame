/**
 * LIGHTFRAME — Manifeste « dernière version » de la distribution publique.
 *
 * Chaque version publie deux fichiers dans le dépôt public des versions :
 * l'archive `lightframe-vX.Y.Z.zip` et `latest.json`. Ce manifeste est le seul lu par le site
 * (page de téléchargement) et par les instances auto-hébergées (mises à jour) : il donne
 * l'adresse, la taille et l'empreinte SHA-256 de l'archive, et il est signé (Ed25519) avec une
 * clé que seul le workflow de publication détient.
 *
 * JavaScript pur, sans dépendance : partagé par le Worker et par les scripts Node.
 */

import { parseVersion } from '../utils/semver.js';

/** Dépôt public qui ne contient que les versions publiées. */
export const RELEASES_REPO = 'Soflutionltd/lightframe-releases';
export const MANIFEST_NAME = 'latest.json';
export const MANIFEST_URL = `https://github.com/${RELEASES_REPO}/releases/latest/download/${MANIFEST_NAME}`;

/** Clé publique Ed25519 (32 octets, base64) de la signature des versions. */
export const RELEASE_PUBLIC_KEY = 'f64txA7jibtYvXIU9mNYQi8zD0rFEt+gpTPUrDlNyEg=';

/**
 * @typedef {object} ReleaseManifest
 * @property {string} version         « 1.2.3 », sans « v ».
 * @property {string} publishedAt     Date ISO.
 * @property {string} notes           Notes de version (texte).
 * @property {unknown} highlights     Nouveautés rédigées (src/lib/release-notes/data), ou null.
 * @property {{ name: string, url: string, sha256: string, size: number }} archive
 */

/** Motif d'un manifeste refusé ; `code` choisit le message montré à l'administrateur. */
export class ManifestError extends Error {
  /** @param {'format' | 'signature' | 'archive'} code @param {string} detail */
  constructor(code, detail) {
    super(`Manifeste de version refusé (${code}) : ${detail}`);
    this.name = 'ManifestError';
    this.code = code;
  }
}

/** @param {string} version */
export function archiveName(version) {
  const { major, minor, patch } = parseVersion(version);
  return `lightframe-v${major}.${minor}.${patch}.zip`;
}

/**
 * Adresse de l'archive d'une version : la seule qu'une instance accepte de télécharger.
 * @param {string} version
 */
export function archiveUrl(version) {
  const { major, minor, patch } = parseVersion(version);
  return `https://github.com/${RELEASES_REPO}/releases/download/v${major}.${minor}.${patch}/${archiveName(version)}`;
}

/** @param {string} value */
function fromBase64(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/**
 * Vérifie la signature de `latest.json` puis son contenu ; renvoie le manifeste.
 * Le fichier est une enveloppe `{ payload, signature }` : la signature porte sur les octets
 * exacts de `payload` (texte JSON), ce qui évite toute réécriture avant vérification.
 *
 * @param {string} text Contenu de latest.json.
 * @param {string} [publicKey] Clé publique en base64 (celle de LightFrame par défaut).
 * @returns {Promise<ReleaseManifest>}
 */
export async function verifyManifest(text, publicKey = RELEASE_PUBLIC_KEY) {
  let envelope;
  try {
    envelope = JSON.parse(text);
  } catch {
    throw new ManifestError('format', 'JSON illisible');
  }
  if (typeof envelope?.payload !== 'string' || typeof envelope?.signature !== 'string') {
    throw new ManifestError('format', 'enveloppe { payload, signature } attendue');
  }

  let valid = false;
  try {
    const key = await crypto.subtle.importKey('raw', fromBase64(publicKey), { name: 'Ed25519' }, false, ['verify']);
    valid = await crypto.subtle.verify(
      { name: 'Ed25519' },
      key,
      fromBase64(envelope.signature),
      new TextEncoder().encode(envelope.payload)
    );
  } catch {
    throw new ManifestError('signature', 'signature illisible');
  }
  if (!valid) throw new ManifestError('signature', 'signature invalide');

  /** @type {ReleaseManifest} */
  let manifest;
  try {
    manifest = JSON.parse(envelope.payload);
    parseVersion(manifest.version);
  } catch {
    throw new ManifestError('format', 'contenu signé illisible');
  }
  const archive = manifest.archive;
  if (
    typeof archive?.sha256 !== 'string' ||
    !/^[0-9a-f]{64}$/.test(archive.sha256) ||
    !Number.isInteger(archive.size) ||
    archive.size <= 0 ||
    typeof manifest.publishedAt !== 'string' ||
    typeof manifest.notes !== 'string'
  ) {
    throw new ManifestError('format', 'champs manquants');
  }
  // Même signé, un manifeste ne fait télécharger que depuis le dépôt des versions.
  if (archive.url !== archiveUrl(manifest.version) || archive.name !== archiveName(manifest.version)) {
    throw new ManifestError('archive', `adresse inattendue (${String(archive.url)})`);
  }
  return manifest;
}

/** Empreinte SHA-256 hexadécimale. @param {ArrayBuffer} bytes */
export async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
