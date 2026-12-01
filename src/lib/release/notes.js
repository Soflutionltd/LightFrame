/**
 * LIGHTFRAME — Lectures partagées par la fabrication des versions (Node) et par l'instance.
 */

/**
 * Étiquettes des migrations de Durable Objects déclarées dans un wrangler.toml.
 * @param {string} config
 */
export function durableObjectTags(config) {
  return [...config.matchAll(/^\[\[migrations\]\]\s*\ntag = "([^"]+)"/gm)].map((match) => match[1]);
}

/**
 * Notes de version lisibles par un client.
 *
 * Même règle que `cleanNotes` du service de la flotte (updater/src/index.ts), qui reste un
 * Worker à part : les notes de release-please perdent leurs liens de commits et leurs
 * références techniques.
 *
 * @param {string} markdown
 */
export function cleanNotes(markdown) {
  return markdown
    .replace(/^## \[?[\d.]+\]?.*$/m, '')
    .replace(/\s*\(\[[0-9a-f]{7,40}\]\([^)]*\)\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^### /gm, '')
    .replace(/^\* /gm, '• ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
