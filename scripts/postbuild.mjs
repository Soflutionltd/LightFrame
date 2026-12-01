/**
 * LIGHTFRAME — Après `vite build`.
 *
 * Sur Workers, tout le dossier de sortie est publié comme fichiers statiques,
 * sauf ce que liste `.assetsignore`. L'adaptateur y met `_worker.js` mais pas
 * sa source map : sans cet ajout, le code serveur complet serait public.
 *
 * L'adaptateur n'exporte que `fetch`. Son Worker devient `_sveltekit.js` et un
 * `_worker.js` l'enveloppe pour ajouter `scheduled` : le déclencheur (`[triggers]` de
 * wrangler.toml, toutes les 5 minutes) lance les publications programmées, les analyses de
 * vitesse en attente et le suivi des mises à jour d'une instance auto-hébergée (qui ne cherche
 * une version qu'une fois par heure) et, une fois par heure,
 * le contrôle de sécurité, les sauvegardes programmées et les traductions en attente, par leurs
 * routes internes, avec un jeton dérivé de BETTER_AUTH_SECRET.
 *
 * L'enveloppe exporte aussi `PageRoom`, le Durable Object des pages ouvertes à plusieurs
 * (liaison `PAGE_ROOMS` de wrangler.toml). Son code vit dans le serveur SvelteKit
 * (src/lib/server/collab) : la classe le récupère une fois le serveur chargé dans son isolat.
 */
import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const outDir = join(process.cwd(), '.svelte-kit', 'cloudflare');
const ignoreFile = join(outDir, '.assetsignore');
const workerFile = join(outDir, '_worker.js');
const sveltekitFile = join(outDir, '_sveltekit.js');
const entries = ['_worker.js.map', '_sveltekit.js', '_sveltekit.js.map'];
const WRAPPER_MARK = '// lightframe: worker wrapper (scheduled + PageRoom)';

if (!existsSync(outDir)) {
  throw new Error(`Sortie de build introuvable : ${outDir}`);
}

const current = existsSync(ignoreFile) ? readFileSync(ignoreFile, 'utf8').split(/\r?\n/) : [];
const missing = entries.filter((entry) => !current.includes(entry));

if (missing.length > 0) {
  const prefix = current.length > 0 && current.at(-1) !== '' ? '\n' : '';
  appendFileSync(ignoreFile, `${prefix}${missing.join('\n')}\n`);
}

if (!existsSync(workerFile)) {
  throw new Error(`Worker de l'adaptateur introuvable : ${workerFile}`);
}

// Relancé sans nouveau `vite build` : l'enveloppe est déjà en place.
if (!readFileSync(workerFile, 'utf8').startsWith(WRAPPER_MARK)) {
  renameSync(workerFile, sveltekitFile);
  writeFileSync(
    workerFile,
    `${WRAPPER_MARK}
import { DurableObject } from 'cloudflare:workers';
import sveltekit from './_sveltekit.js';

/** Salle d'une page ouverte à plusieurs : l'implémentation est enregistrée par src/hooks.server.ts. */
export class PageRoom extends DurableObject {
  async room() {
    if (!this.handler) {
      if (!globalThis.__lightframePageRoom) {
        // Une requête interne charge le serveur (donc ses hooks) dans cet isolat.
        await sveltekit.fetch(new Request('https://lightframe.internal/api/internal/room-boot'), this.env, this.ctx);
      }
      if (!globalThis.__lightframePageRoom) {
        throw new Error("Salle de page : implémentation absente après le chargement du serveur.");
      }
      this.handler = globalThis.__lightframePageRoom(this.ctx);
    }
    return this.handler;
  }
  async fetch(request) {
    return (await this.room()).fetch(request);
  }
  async webSocketMessage(ws, message) {
    return (await this.room()).webSocketMessage(ws, message);
  }
  async webSocketClose(ws) {
    return (await this.room()).webSocketClose(ws);
  }
  async webSocketError(ws) {
    return (await this.room()).webSocketError(ws);
  }
}

// Même calcul que cronToken() de src/lib/server/security/cron.ts.
async function cronToken(secret) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(\`lf-cron:\${secret}\`));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export default {
  ...sveltekit,
  async scheduled(controller, env, ctx) {
    const token = await cronToken(env.BETTER_AUTH_SECRET);
    const failures = [];
    // Le déclencheur passe toutes les 5 minutes pour les publications programmées et les analyses de vitesse ;
    // les tâches horaires ne tournent qu'au passage de :15.
    const minute = new Date(controller.scheduledTime).getUTCMinutes();
    const tasks = [['Publications programmées', 'publish-cron'], ['Analyses de vitesse', 'speed-cron'], ['Mises à jour', 'update-cron']];
    if (minute >= 15 && minute < 20) {
      tasks.push(['Contrôle de sécurité', 'security-cron'], ['Sauvegardes', 'backup-cron'], ['Traductions', 'translation-cron']);
    }
    // Chaque tâche a sa route interne ; l'échec de l'une n'empêche pas l'autre.
    for (const [name, path] of tasks) {
      // Origine identique à l'URL : sinon SvelteKit refuse le POST (protection CSRF).
      const response = await sveltekit.fetch(
        new Request(\`https://lightframe.internal/api/internal/\${path}\`, {
          method: 'POST',
          headers: { origin: 'https://lightframe.internal', 'x-lf-cron': token }
        }),
        env,
        ctx
      );
      if (!response.ok) failures.push(\`\${name} : réponse \${response.status} (\${await response.text()})\`);
    }
    if (failures.length > 0) throw new Error(failures.join(' | '));
  }
};
`
  );
}
