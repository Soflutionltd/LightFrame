/**
 * LIGHTFRAME - Statistiques : conversions enregistrées côté serveur.
 *
 * Une demande envoyée compte même quand le visiteur bloque les scripts de mesure. Elle
 * rejoint la visite en cours (même empreinte du jour) et hérite de sa source. L'événement
 * ne garde ni l'identifiant de la demande ni rien de ce que le visiteur a saisi.
 */
import { getServerD1 } from '#lib/db/server.js';
import { isBot, utcDay } from './classify';
import { requestGeo, visitorContext } from './context';
import { compactAnalytics, recordEvent } from './store';

export async function recordConversion(input: {
	request: Request;
	url: URL;
	siteId: string;
	clientAddress: string;
	goal: 'inquiry';
	/** Nature de ce qui a été demandé (œuvre, artiste, contact…), jamais le contenu. */
	label: string;
}): Promise<void> {
	const db = getServerD1();
	if (!db) return;
	const userAgent = input.request.headers.get('user-agent') ?? '';
	if (isBot(userAgent)) return;

	const now = new Date();
	const context = await visitorContext(db, {
		siteId: input.siteId,
		ip: input.clientAddress,
		userAgent,
		cf: requestGeo(input.request),
		now
	});
	await recordEvent(
		db,
		{
			siteId: input.siteId,
			type: 'conversion',
			path: input.url.pathname.slice(0, 300),
			pageId: null,
			pageviewId: null,
			visitor: context.visitor,
			attribution: null,
			geo: context.geo,
			agent: context.agent,
			screen: null,
			language: null,
			target: { blockId: null, blockComponent: 'InquiryForm', label: input.label.slice(0, 80), href: null, linkKind: null },
			goal: input.goal
		},
		now
	);
	if (context.isNewDay) await compactAnalytics(db, utcDay(now));
}
