/**
 * LIGHTFRAME - Statistiques d'application : réception d'un événement (`POST /api/collect/app`).
 *
 * La clé d'envoi désigne le site ; le corps n'en nomme aucun. L'adresse IP sert seulement à
 * l'empreinte anonyme du jour et n'est jamais enregistrée.
 */
import { waitUntil } from 'cloudflare:workers';
import { getServerD1, getServerDb } from '#lib/db/server.js';
import { hasExtension } from '#lib/extensions/index.js';
import { APP_EVENTS_SCOPE, authenticateBearer, isAppEventsKey, resolveKeysDb } from '#lib/server/api-keys.js';
import { maskContactDetails, normalizeLanguage, utcDay } from '../analytics/classify';
import { requestGeo, visitorContext } from '../analytics/context';
import { compactAnalytics } from '../analytics/store';
import { APP_EVENT_LABEL_MAX, APP_EVENT_MAX_BYTES, appEventSchema } from './payload';
import { isAppRateLimited, recordAppEvent } from './store';

const NO_STORE = { 'cache-control': 'no-store' };

const accepted = () => new Response(null, { status: 204, headers: NO_STORE });
const refused = (status: number, message: string) => Response.json({ message }, { status, headers: NO_STORE });

function cleanLabel(label: string | undefined): string | null {
	if (label === undefined) return null;
	const masked = maskContactDetails(label).replace(/\s+/g, ' ').trim();
	return masked === '' ? null : masked.slice(0, APP_EVENT_LABEL_MAX);
}

export async function collectAppEvent(input: { request: Request; clientAddress: string }): Promise<Response> {
	const { request } = input;
	const keysDb = resolveKeysDb();
	const db = getServerD1();
	if (!keysDb || !db) return refused(503, 'D1 required');

	const auth = await authenticateBearer(keysDb, request.headers.get('authorization'));
	if (!auth) return refused(401, 'Invalid or missing API key');
	// Ni une clé complète (`*`), ni une clé d'un autre droit : seule une clé d'envoi, liée à un site.
	if (!isAppEventsKey(auth.scopes) || !auth.siteId) return refused(403, `Missing scope: ${APP_EVENTS_SCOPE}`);

	if (Number(request.headers.get('content-length') ?? 0) > APP_EVENT_MAX_BYTES) return refused(413, 'Payload too large');
	const body = await request.text();
	if (body.length > APP_EVENT_MAX_BYTES) return refused(413, 'Payload too large');

	let json: unknown;
	try {
		json = JSON.parse(body);
	} catch {
		return refused(400, 'Invalid JSON');
	}
	const parsed = appEventSchema.safeParse(json);
	if (!parsed.success) return refused(400, 'Invalid payload');
	const payload = parsed.data;

	// Extension inactive (ou site supprimé) : accepté sans rien écrire, pas même le sel du jour.
	const site = await getServerDb().getSite(auth.siteId);
	if (!site || !hasExtension(site.extensions, 'appstats')) return accepted();

	const now = new Date();
	const context = await visitorContext(db, {
		siteId: site.id,
		ip: input.clientAddress,
		userAgent: request.headers.get('user-agent') ?? '',
		cf: requestGeo(request),
		now
	});
	if (await isAppRateLimited(db, site.id, context.visitor, now)) return refused(429, 'Too many events');

	await recordAppEvent(
		db,
		{
			siteId: site.id,
			visitor: context.visitor,
			type: payload.type,
			name: payload.type === 'open' ? null : payload.name,
			label: payload.type === 'open' ? null : cleanLabel(payload.label),
			platform: payload.platform,
			appVersion: payload.app_version ?? null,
			osVersion: payload.os_version ?? null,
			language: normalizeLanguage(payload.language),
			country: context.geo.country
		},
		now
	);
	// Ce premier événement de la journée a créé le sel : le compactage (et la purge à 25 mois) lui revient.
	if (context.isNewDay) waitUntil(compactAnalytics(db, utcDay(now)));

	return accepted();
}
