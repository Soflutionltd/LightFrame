/**
 * LIGHTFRAME — Présentation du site à Resend (« Client ID Metadata Document »).
 *
 * L'adresse de ce document est l'identifiant du site comme client OAuth de Resend : aucune
 * application à enregistrer, il suffit que le site réponde sur son propre nom.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { clientDocument, senderName } from '#lib/server/resend-connect.js';
import { isSiteInstance } from '#lib/server/site-loader.js';

export const GET: RequestHandler = async ({ url }) => {
	if (!isSiteInstance()) throw error(404, 'Page introuvable');
	const db = getServerD1();
	if (!db) throw error(503, 'Base indisponible');
	// Resend garde le document 5 minutes au moins : inutile de le relire plus souvent.
	return json(clientDocument(url.origin, (await senderName(db)) || url.hostname), { headers: { 'cache-control': 'public, max-age=300' } });
};
