#!/usr/bin/env node
/**
 * LIGHTFRAME — Contrôle de l'administration sur la recette, dans un vrai navigateur.
 *
 * Se connecte avec le compte de contrôle (mot de passe puis code de double authentification),
 * ouvre chaque écran de l'administration et échoue si l'un répond en erreur, renvoie à la
 * connexion, ou écrit une erreur dans la console. Une capture de chaque écran est gardée
 * (dossier CAPTURES, « recette-captures » par défaut) pour la relecture visuelle.
 *
 * Variables : URL (adresse de la recette), RECETTE_EMAIL, RECETTE_PASSWORD, RECETTE_TOTP_SECRET.
 * Playwright n'est pas une dépendance du produit : le workflow « Recette » l'installe pour ce contrôle.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { totp } from '../lib/totp.mjs';

/** Écrans ouverts, relatifs à l'administration du site. */
const SCREENS = [
  '', '/pages', '/blog', '/media', '/inquiries', '/statistics', '/speed', '/security', '/backups',
  '/domain', '/seo', '/translations', '/extensions', '/settings', '/users'
];
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Variable manquante : ${name}`);
  return value;
}

async function signIn(context, origin) {
  const headers = { origin, 'content-type': 'application/json' };
  const password = await context.request.post(`${origin}/api/auth/sign-in/email`, {
    headers,
    data: { email: required('RECETTE_EMAIL'), password: required('RECETTE_PASSWORD') }
  });
  if (!password.ok()) throw new Error(`Connexion refusée (${password.status()}) : vérifiez RECETTE_EMAIL et RECETTE_PASSWORD.`);
  const code = await context.request.post(`${origin}/api/auth/two-factor/verify-totp`, {
    headers,
    data: { code: totp(required('RECETTE_TOTP_SECRET')) }
  });
  if (!code.ok()) throw new Error(`Code de double authentification refusé (${code.status()}) : vérifiez RECETTE_TOTP_SECRET.`);
}

async function main() {
  const origin = required('URL').replace(/\/$/, '');
  const captures = process.env.CAPTURES || 'recette-captures';
  mkdirSync(captures, { recursive: true });

  const browser = await chromium.launch();
  const problems = [];
  try {
    const context = await browser.newContext({ viewport: DESKTOP, locale: 'fr-FR' });
    await signIn(context, origin);
    const page = await context.newPage();

    /** Erreurs écrites par la page pendant l'écran en cours. */
    let noise = [];
    page.on('console', (message) => {
      if (message.type() === 'error') noise.push(message.text());
    });
    page.on('pageerror', (error) => noise.push(error.message));

    const visit = async (path, name, viewport) => {
      noise = [];
      await page.setViewportSize(viewport);
      const response = await page.goto(`${origin}/admin${path}`, { waitUntil: 'networkidle', timeout: 45_000 });
      const status = response?.status() ?? 0;
      if (status >= 400 || status === 0) problems.push(`${name} : réponse ${status}`);
      else {
        // Une session refusée renvoie à /admin/login, un rôle insuffisant hors de l'administration.
        const landed = new URL(page.url()).pathname;
        if (!landed.startsWith('/admin') || landed.startsWith('/admin/login')) problems.push(`${name} : renvoyé vers ${landed}`);
      }
      for (const text of noise) problems.push(`${name} : erreur dans la console : ${text.slice(0, 300)}`);
      await page.screenshot({ path: join(captures, `${name}.png`), fullPage: true });
      console.log(`  ${status} ${name}`);
    };

    for (const path of SCREENS) await visit(path, path ? path.slice(1) : 'tableau-de-bord', DESKTOP);
    // Sur téléphone : l'accueil et une liste, les deux mises en page les plus sensibles à la largeur.
    await visit('', 'tableau-de-bord-telephone', PHONE);
    await visit('/pages', 'pages-telephone', PHONE);
  } finally {
    await browser.close();
  }

  if (problems.length > 0) {
    throw new Error(`Administration en défaut sur la recette :\n  ${problems.join('\n  ')}`);
  }
  console.log(`✓ ${SCREENS.length} écrans de l'administration ouverts sans erreur ; captures dans ${captures}/`);
}

main().catch((error) => {
  console.error(`✗ ${error instanceof Error ? error.message : error}`);
  process.exit(1);
});
