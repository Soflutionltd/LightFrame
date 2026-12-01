/**
 * Traductions en attente, reprises chaque heure par le déclencheur `scheduled` du Worker.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { translationContext } from '#lib/server/content-i18n/context.js';
import { runQueue } from '#lib/server/content-i18n/engine.js';
import { isCronRequest } from '#lib/server/security/cron.js';

/** Un article encore en cours de saisie depuis moins de cinq minutes attend le passage suivant. */
const SETTLE_MS = 5 * 60_000;

export const POST: RequestHandler = async ({ request }) => {
	if (!(await isCronRequest(request))) error(404, 'Not found');
	const ctx = translationContext();
	if (!ctx) return json({ skipped: 'no_db' });
	return json(await runQueue(ctx, { deadline: Date.now() + 120_000 }, undefined, SETTLE_MS));
};
