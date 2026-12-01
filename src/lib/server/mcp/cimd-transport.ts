/**
 * LIGHTFRAME — Lecture du document de métadonnées d'un assistant IA (CIMD).
 *
 * Un assistant s'identifie par une adresse (`client_id`) où il publie son nom et ses adresses de
 * retour. Cette adresse vient de l'extérieur : elle passe le contrôle de public-fetch.ts, et aucune
 * redirection n'est suivie.
 */
import { assertPublicHttpsUrl } from './public-fetch.js';

export async function fetchClientMetadataResource(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
	// L'appelant demande `redirect: "error"`, que l'environnement Workers refuse. « manual » donne la
	// même garantie : une redirection revient en 3xx et n'est jamais suivie.
	const request = new Request(input, { ...init, redirect: 'manual' });
	if (request.method !== 'GET' && request.method !== 'HEAD') {
		throw new TypeError('client metadata is only read with GET or HEAD');
	}
	await assertPublicHttpsUrl(new URL(request.url), request.signal);
	return fetch(request);
}
