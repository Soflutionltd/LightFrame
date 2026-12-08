/**
 * LIGHTFRAME — Après `vite build`.
 *
 * Sur Workers, tout le dossier de sortie est publié comme fichiers statiques,
 * sauf ce que liste `.assetsignore`. L'adaptateur y met `_worker.js` mais pas
 * sa source map : sans cet ajout, le code serveur complet serait public.
 *
 * L'adaptateur n'exporte que `fetch`. Son Worker devient `_sveltekit.js` et un
 * `_worker.js` l'enveloppe pour ajouter `scheduled` : le déclencheur (`[triggers]` de
 * wrangler.toml, toutes les 5 minutes) lance les publications programmées et les analyses de
 * vitesse en attente et, une fois par heure, le suivi des mises à jour d'une instance
 * auto-hébergée, le contrôle de sécurité, les sauvegardes programmées et les traductions en
 * attente, par leurs routes internes, avec un jeton dérivé de BETTER_AUTH_SECRET. Le tri des
 * tâches (scripts/worker/cron-plan.js, copié en `_cron-plan.js`) lit la base d'abord : un passage
 * sans rien à faire ne passe pas par le serveur SvelteKit.
 *
 * L'enveloppe exporte aussi `PageRoom`, le Durable Object des pages ouvertes à plusieurs
 * (liaison `PAGE_ROOMS` de wrangler.toml). Son code vit dans le serveur SvelteKit
 * (src/lib/server/collab) : la classe le récupère une fois le serveur chargé dans son isolat.
 *
 * Sortie « pages » (`LF_BUILD_TARGET=pages`, Worker public léger, voir
 * scripts/build/route-targets.mjs) : seule la source map est masquée. Ce Worker ne sert que des
 * pages, sans tâches planifiées ni salles de page : il garde le `fetch` de l'adaptateur tel quel.
 */
import { appendFileSync, copyFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const pagesBuild = process.env.LF_BUILD_TARGET === 'pages';
const outDir = join(process.cwd(), pagesBuild ? '.svelte-kit-pages' : '.svelte-kit', 'cloudflare');
const ignoreFile = join(outDir, '.assetsignore');
const workerFile = join(outDir, '_worker.js');
const sveltekitFile = join(outDir, '_sveltekit.js');
const cronPlanFile = join(outDir, '_cron-plan.js');
const entries = ['_worker.js.map', '_sveltekit.js', '_sveltekit.js.map', '_cron-plan.js'];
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

// Tri des tâches planifiées, importé par l'enveloppe ; recopié à chaque passage.
copyFileSync(join(dirname(fileURLToPath(import.meta.url)), 'worker', 'cron-plan.js'), cronPlanFile);

// Relancé sans nouveau `vite build` : l'enveloppe est déjà en place.
if (!pagesBuild && !readFileSync(workerFile, 'utf8').startsWith(WRAPPER_MARK)) {
  renameSync(workerFile, sveltekitFile);
  writeFileSync(
    workerFile,
    `${WRAPPER_MARK}
import { DurableObject } from 'cloudflare:workers';
import sveltekit from './_sveltekit.js';
import { dueTasks } from './_cron-plan.js';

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
  /** Ferme les connexions restées muettes (src/lib/server/collab/socket-expiry.ts). */
  async alarm() {
    return (await this.room()).alarm();
  }
}

// Même calcul que cronToken() de src/lib/server/security/cron.ts.
async function cronToken(secret) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(\`lf-cron:\${secret}\`));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export default {
  ...sveltekit,
  async fetch(request, env, ctx) {
    // Own server (vps/ kit): Caddy ends HTTPS and speaks HTTP to celld, stating the original scheme.
    // Only that setup sets TRUST_FORWARDED_PROTO; on Cloudflare the request is already https.
    if (env.TRUST_FORWARDED_PROTO === 'true' && request.headers.get('x-forwarded-proto') === 'https') {
      const url = new URL(request.url);
      if (url.protocol === 'http:') {
        url.protocol = 'https:';
        request = new Request(url, request);
      }
    }
    return sveltekit.fetch(request, env, ctx);
  },
  async scheduled(controller, env, ctx) {
    // Seules les tâches qui ont du travail en attente passent par le serveur ; les horaires à :15.
    const tasks = await dueTasks(env, controller.scheduledTime);
    if (tasks.length === 0) return;
    const token = await cronToken(env.BETTER_AUTH_SECRET);
    const failures = [];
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
