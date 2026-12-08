#!/usr/bin/env node
/**
 * LIGHTFRAME — `npm run build:pages` : construit la sortie « pages » (Worker public léger) dans
 * `.svelte-kit-pages/cloudflare`, à côté de l'application complète (`npm run build`).
 * Voir scripts/build/route-targets.mjs.
 *
 * Demande LF_BUILD_ID, le même que pour l'application construite avec elle :
 *   LF_BUILD_ID=v1.9.0-abc123 npm run build && LF_BUILD_ID=v1.9.0-abc123 npm run build:pages
 * (ou les deux d'un coup : npm run build:split).
 */
import { execFileSync } from 'node:child_process';

const env = { ...process.env, LF_BUILD_TARGET: 'pages' };
try {
	execFileSync('npx', ['vite', 'build'], { stdio: 'inherit', env });
	execFileSync(process.execPath, ['scripts/postbuild.mjs'], { stdio: 'inherit', env });
} finally {
	// Le build pages fait pointer la config TypeScript générée (node_modules/$app) vers ses propres
	// types : celle de l'application est rétablie, sinon `npm run check`, les tests et l'éditeur
	// vérifieraient le jeu de routes réduit.
	const { LF_BUILD_TARGET: _target, ...appEnv } = process.env;
	execFileSync('npx', ['svelte-kit', 'sync'], { stdio: 'inherit', env: appEnv });
}
