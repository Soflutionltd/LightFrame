/**
 * LIGHTFRAME — Génération de slugs URL.
 *
 * Utilisé pour les fiches d'œuvre (/oeuvres/<slug>) et tout contenu adressable.
 * Les accents sont décomposés puis retirés (« Œuvre à Paris » → « oeuvre-a-paris »).
 */

/** Transforme un libellé en segment d'URL sûr. Renvoie '' si rien d'exploitable. */
export function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/œ/gi, 'oe')
    .replace(/æ/gi, 'ae')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

/**
 * Slug unique dans un ensemble donné : suffixe -2, -3… en cas de collision.
 * `taken` contient les slugs déjà utilisés (même site).
 */
export function uniqueSlug(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const root = slugify(base) || 'item';
  if (!used.has(root)) return root;

  let counter = 2;
  while (used.has(`${root}-${counter}`)) counter++;
  return `${root}-${counter}`;
}
