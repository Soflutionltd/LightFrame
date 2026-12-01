/**
 * LIGHTFRAME - Statistiques : contexte d'une requête (visiteur du jour, lieu, appareil),
 * commun à la collecte et aux conversions enregistrées côté serveur.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import { localTime, parseUserAgent, utcDay, type ClientHints, type UserAgentInfo } from './classify';
import { dailySalt, visitorHash, type EventGeo } from './store';

export type RequestGeo = {
	country?: unknown;
	region?: unknown;
	city?: unknown;
	timezone?: unknown;
};

/** Sur une requête entrante, `request.cf` porte toujours les métadonnées du visiteur, jamais des options de `fetch`. */
export function requestGeo(request: Request): RequestGeo | undefined {
	return request.cf as IncomingRequestCfProperties | undefined;
}

export type VisitorContext = {
	visitor: string;
	/** Premier événement de la journée : le compactage est à lancer. */
	isNewDay: boolean;
	geo: EventGeo;
	agent: UserAgentInfo;
};

const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value.slice(0, 80) : null);

export async function visitorContext(
	db: D1Like,
	input: { siteId: string; ip: string; userAgent: string; cf: RequestGeo | undefined; now: Date; hints?: ClientHints }
): Promise<VisitorContext> {
	const { salt, isNewDay } = await dailySalt(db, utcDay(input.now));
	const { hour, weekday } = localTime(input.now, text(input.cf?.timezone));
	return {
		visitor: await visitorHash(salt, input.siteId, input.ip, input.userAgent),
		isNewDay,
		geo: {
			country: text(input.cf?.country),
			region: text(input.cf?.region),
			city: text(input.cf?.city),
			hour,
			weekday
		},
		agent: parseUserAgent(input.userAgent, input.hints)
	};
}
