import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { APP_ROUTES, PAGES_ROUTES, PAGES_ROUTES_DIR, SHARED_APP_ROUTES, classifyRoutes, preparePagesRoutes } from './route-targets.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ROUTES = join(ROOT, 'src/routes');

/** Fichiers source d'une entrée de route (dossier ou fichier). */
function sourceFiles(path) {
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path).flatMap((entry) => sourceFiles(join(path, entry)));
}

describe('partage des routes entre application et pages', () => {
  it('classe chaque entrée de src/routes dans un seul camp', () => {
    const entries = readdirSync(ROUTES).filter((entry) => entry !== '.DS_Store');
    expect(classifyRoutes(entries)).toEqual({ unclassified: [], inBoth: [], missing: [] });
  });

  it('signale une route oubliée, rangée deux fois ou disparue', () => {
    const result = classifyRoutes(['blog', 'nouvelle-route']);
    expect(result.unclassified).toEqual(['nouvelle-route']);
    expect(result.inBoth).toEqual([]);
    expect(result.missing).toContain('app');
    expect(result.missing).not.toContain('blog');
  });

  it('ne met dans les pages aucune route qui connecte, lit la session ou pose un cookie', () => {
    const offending = [];
    for (const entry of PAGES_ROUTES) {
      for (const file of sourceFiles(join(ROUTES, entry))) {
        if (/getAuth|auth-instance|locals\.(user|session)|cookies\.set|set-cookie/i.test(readFileSync(file, 'utf8'))) {
          offending.push(relative(ROUTES, file));
        }
      }
    }
    expect(offending).toEqual([]);
  });

  it("n'importe rien hors des routes publiques, sauf la feuille de style recopiée", () => {
    const escapes = [];
    for (const entry of PAGES_ROUTES) {
      for (const file of sourceFiles(join(ROUTES, entry))) {
        const imports = readFileSync(file, 'utf8').matchAll(/(?:from\s*|import\s*\(?\s*)['"](\.\.?\/[^'"]+)['"]/g);
        for (const [, specifier] of imports) {
          const target = relative(ROUTES, resolve(dirname(file), specifier));
          if (target.startsWith('..')) escapes.push(`${relative(ROUTES, file)} → ${specifier}`);
        }
      }
    }
    expect(escapes).toEqual(['+layout.svelte → ../app.css']);
  });
});

describe('copie des routes publiques', () => {
  let root;
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  function fakeProject(extra = []) {
    root = mkdtempSync(join(tmpdir(), 'lf-route-targets-'));
    for (const entry of [...PAGES_ROUTES, ...APP_ROUTES, ...SHARED_APP_ROUTES, ...extra]) {
      const path = join(root, 'src/routes', entry);
      // Fichiers de la racine (+layout.svelte…) ; tout le reste est un dossier, comme dans le dépôt.
      if (entry.startsWith('+')) {
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, entry);
      } else {
        mkdirSync(path, { recursive: true });
        writeFileSync(join(path, '+server.ts'), entry);
      }
    }
    return root;
  }

  it('recopie les seules routes publiques, les routes internes partagées et la feuille de style', () => {
    const target = preparePagesRoutes(fakeProject());
    expect(target).toBe(join(root, PAGES_ROUTES_DIR));
    expect(readdirSync(target).sort()).toEqual([...PAGES_ROUTES, 'api'].sort());
    expect(readdirSync(join(target, 'api'))).toEqual(['internal']);
    expect(existsSync(join(target, 'api/internal/instance-mode/+server.ts'))).toBe(true);
    expect(readFileSync(join(target, '..', 'app.css'), 'utf8')).toContain("@import '../src/app.css';");
    expect(existsSync(join(target, 'app'))).toBe(false);
  });

  it('refuse de construire avec une route non classée', () => {
    expect(() => preparePagesRoutes(fakeProject(['nouvelle-route']))).toThrow('route non classée : nouvelle-route');
  });
});
