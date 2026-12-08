/**
 * LIGHTFRAME — Micro-script de présence pour pages publiques (membres connectés) et écrans reliés.
 *
 * Paramètre dynamique `[file]` plutôt qu'un dossier `client.js/` : `@sveltejs/adapter-cloudflare`
 * appelle `readFileSync` sur toute entrée finissant par `.js`, ce qui provoque `EISDIR` sur un dossier.
 */
import type { RequestHandler } from './$types';
import { presenceClientScript } from '#lib/server/presence/client-script.js';

export const GET: RequestHandler = ({ params }) => {
	if (params.file !== 'client.js') return new Response('Not found', { status: 404 });
	return new Response(presenceClientScript(), {
		headers: {
			'content-type': 'application/javascript; charset=utf-8',
			'cache-control': 'public, max-age=300'
		}
	});
};
