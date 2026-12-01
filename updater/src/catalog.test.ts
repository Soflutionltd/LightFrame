import { describe, expect, it } from 'vitest';
import { CATALOG, CATALOG_LOCALES } from './catalog';

describe('bibliothèque des extensions', () => {
  it('identifiants uniques, au format des identifiants d’extension', () => {
    const ids = CATALOG.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/);
  });

  it('nom et description dans toutes les langues de l’administration', () => {
    for (const entry of CATALOG) {
      for (const locale of CATALOG_LOCALES) {
        expect(entry.name[locale].trim(), `${entry.id}.name.${locale}`).not.toBe('');
        expect(entry.description[locale].trim(), `${entry.id}.description.${locale}`).not.toBe('');
      }
    }
  });
});
