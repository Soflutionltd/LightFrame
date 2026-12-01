import { describe, expect, it } from 'vitest';
import { getByPath, resolveBlockProps } from './bindings';
import { slugify, uniqueSlug } from '#lib/utils/slug.js';
import type { Block } from '#lib/types/index.js';

function block(partial: Partial<Block>): Block {
  return { id: 'b1', component: 'Text', props: {}, styles: {}, ...partial };
}

describe('getByPath', () => {
  it('lit un chemin imbriqué', () => {
    expect(getByPath({ item: { title: 'Silences' } }, 'item.title')).toBe('Silences');
  });

  it('renvoie undefined sur un chemin absent', () => {
    expect(getByPath({ item: {} }, 'item.title')).toBeUndefined();
    expect(getByPath({}, 'item.nested.deep')).toBeUndefined();
    expect(getByPath({ item: 'texte' }, 'item.title')).toBeUndefined();
  });
});

describe('resolveBlockProps', () => {
  it('rend les props telles quelles sans liaison', () => {
    const b = block({ props: { content: 'statique' } });
    expect(resolveBlockProps(b, {})).toBe(b.props);
  });

  it('remplace la prop par la valeur liée', () => {
    const b = block({
      props: { content: 'repli' },
      bindings: { content: { kind: 'field', path: 'item.description' } }
    });
    expect(resolveBlockProps(b, { item: { description: 'Huile sur toile' } })).toEqual({
      content: 'Huile sur toile'
    });
  });

  it('garde le repli quand la donnée liée manque', () => {
    const b = block({
      props: { content: 'repli' },
      bindings: { content: { kind: 'field', path: 'item.description' } }
    });
    expect(resolveBlockProps(b, { item: {} })).toEqual({ content: 'repli' });
    expect(resolveBlockProps(b, { item: { description: null } })).toEqual({ content: 'repli' });
  });

  it('laisse intactes les props non liées', () => {
    const b = block({
      props: { text: 'Titre', level: 'h1' },
      bindings: { text: { kind: 'field', path: 'item.title' } }
    });
    expect(resolveBlockProps(b, { item: { title: 'Nocturne' } })).toEqual({
      text: 'Nocturne',
      level: 'h1'
    });
  });
});

describe('slugify', () => {
  it('retire accents et ligatures', () => {
    expect(slugify('Élie Bénard')).toBe('elie-benard');
    expect(slugify('Cœur à l’œuvre')).toBe('coeur-a-l-oeuvre');
  });

  it('normalise séparateurs et bords', () => {
    expect(slugify('  Horizon   bas !! ')).toBe('horizon-bas');
    expect(slugify('***')).toBe('');
  });
});

describe('uniqueSlug', () => {
  it('renvoie la racine quand elle est libre', () => {
    expect(uniqueSlug('Silences', ['nocturne'])).toBe('silences');
  });

  it('suffixe en cas de collision', () => {
    expect(uniqueSlug('Silences', ['silences'])).toBe('silences-2');
    expect(uniqueSlug('Silences', ['silences', 'silences-2'])).toBe('silences-3');
  });

  it('retombe sur « item » quand le titre ne donne rien', () => {
    expect(uniqueSlug('***', [])).toBe('item');
  });
});
