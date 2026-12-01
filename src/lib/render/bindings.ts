/**
 * LIGHTFRAME — Résolution des props liées au contexte de rendu.
 *
 * Un bloc peut déclarer `bindings: { prop: { kind: 'field', path: 'item.title' } }`.
 * Au rendu, la valeur est lue dans le scope (par exemple l'œuvre de la page
 * courante) et remplace la prop statique.
 *
 * Portée volontairement minimale : chemins pointés uniquement, aucune
 * expression. C'est le socle du `bind` du schéma cible ; toute logique en plus
 * appartient au widget, pas au format de données.
 */

import type { Block } from '#lib/types/index.js';

/** Données disponibles pour les liaisons (ex. `{ item: artwork }`). */
export type RenderScope = Record<string, unknown>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Lit `a.b.c` dans le scope. Renvoie `undefined` si le chemin n'existe pas
 * (le bloc retombe alors sur sa prop statique).
 */
export function getByPath(scope: RenderScope, path: string): unknown {
  if (!path) return undefined;

  let current: unknown = scope;
  for (const segment of path.split('.')) {
    if (!isRecord(current)) return undefined;
    current = current[segment];
  }
  return current;
}

/**
 * Props finales d'un bloc : statiques, surchargées par les liaisons résolues.
 * Une liaison dont la valeur est absente (`undefined` ou `null`) laisse la prop
 * statique en place, ce qui évite d'effacer un contenu de repli.
 */
export function resolveBlockProps(block: Block, scope: RenderScope): Record<string, unknown> {
  if (!block.bindings) return block.props;

  const resolved: Record<string, unknown> = { ...block.props };
  for (const [key, binding] of Object.entries(block.bindings)) {
    const value = getByPath(scope, binding.path);
    if (value !== undefined && value !== null) resolved[key] = value;
  }
  return resolved;
}
