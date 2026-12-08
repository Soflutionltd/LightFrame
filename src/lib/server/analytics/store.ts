/**
 * LIGHTFRAME - Statistiques : écriture des événements, visites et compactage (D1).
 *
 * Le détail des événements sert les 13 derniers mois ; au-delà, seuls les totaux
 * journaliers (`analytics_daily`) sont gardés, 25 mois au plus. Les événements d'application
 * (`app_events`) suivent la même limite de 25 mois.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import type { VitalName } from '#lib/types/analytics.js';
import { CONTACT_LINK_KINDS, shiftDay, utcDay, type Attribution, type LinkKind, type UserAgentInfo } from './classify';

export const RAW_RETENTION_DAYS = 396;
export const DAILY_RETENTION_DAYS = 761;
/** Au-delà de 30 minutes sans événement, la visite suivante commence (règle de Google Analytics). */
export const SESSION_TIMEOUT_MS = 30 * 60 * 1000;
/** Une visite engagée dure au moins 10 secondes, ou compte deux pages, une demande ou un contact. */
export const ENGAGED_SESSION_MS = 10_000;
export const MAX_ENGAGED_MS = 30 * 60 * 1000;

const CONTACT_SQL = CONTACT_LINK_KINDS.map((kind) => `'${kind}'`).join(', ');

/**
 * Agrégats d'une visite sur un ensemble d'événements `e` : base commune des courbes,
 * des totaux et des classements.
 */
export const SESSION_AGGREGATES = `
	SUM(type = 'pageview') AS pv,
	SUM(type = 'click') AS clk,
	SUM(type = 'conversion') AS conv,
	SUM(type = 'click' AND link_kind IN (${CONTACT_SQL})) AS ct,
	COALESCE(SUM(engaged_ms), 0) AS eng`;

/** Une visite rebondit quand elle n'est pas engagée. */
export const BOUNCE_SQL = `(pv <= 1 AND eng < ${ENGAGED_SESSION_MS} AND conv = 0 AND ct = 0)`;

export type EventGeo = {
	country: string | null;
	region: string | null;
	city: string | null;
	hour: number;
	weekday: number;
};

export type EventTarget = {
	blockId: string | null;
	blockComponent: string | null;
	label: string | null;
	href: string | null;
	linkKind: LinkKind | null;
};

export type AnalyticsEvent = {
	siteId: string;
	type: 'pageview' | 'click' | 'form' | 'conversion';
	path: string;
	pageId: string | null;
	pageviewId: string | null;
	visitor: string;
	/** Provenance de la page vue ; null pour un clic ou une conversion (ils héritent de la visite). */
	attribution: Attribution | null;
	geo: EventGeo;
	agent: UserAgentInfo;
	screen: string | null;
	language: string | null;
	target: EventTarget | null;
	goal: string | null;
};

/** Ce que seule la page vue apporte (navigateur), repris par les autres événements de la visite. */
type DeviceDetails = {
	brand: string | null;
	model: string | null;
	os_version: string | null;
	screen: string | null;
	language: string | null;
};

type SessionAttributes = {
	session: string;
	landing_path: string | null;
	referrer: string | null;
	source: string | null;
	channel: string | null;
	utm_medium: string | null;
	utm_campaign: string | null;
	utm_term: string | null;
	utm_content: string | null;
	click_network: string | null;
};

function randomHex(bytes: number): string {
	const values = crypto.getRandomValues(new Uint8Array(bytes));
	return Array.from(values, (value) => value.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(input: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
	return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('');
}

/**
 * Sel du jour. Le premier événement d'une nouvelle journée le crée et déclenche le
 * compactage (`isNewDay`), ce qui évite une tâche planifiée par instance.
 */
export async function dailySalt(db: D1Like, day: string): Promise<{ salt: string; isNewDay: boolean }> {
	const existing = await db
		.prepare('SELECT salt FROM analytics_salts WHERE day = ?')
		.bind(day)
		.first<{ salt: string }>();
	if (existing) return { salt: existing.salt, isNewDay: false };

	const created = await db
		.prepare(
			'INSERT INTO analytics_salts (day, salt) VALUES (?, ?) ON CONFLICT(day) DO NOTHING RETURNING salt'
		)
		.bind(day, randomHex(32))
		.first<{ salt: string }>();
	if (created) return { salt: created.salt, isNewDay: true };

	const concurrent = await db
		.prepare('SELECT salt FROM analytics_salts WHERE day = ?')
		.bind(day)
		.first<{ salt: string }>();
	if (!concurrent) throw new Error('Sel des statistiques introuvable après sa création.');
	return { salt: concurrent.salt, isNewDay: false };
}

/** Empreinte anonyme du visiteur pour la journée : ni l'IP ni le navigateur ne sont gardés. */
export function visitorHash(salt: string, siteId: string, ip: string, userAgent: string): Promise<string> {
	return sha256Hex(`${salt}|${siteId}|${ip}|${userAgent}`).then((hex) => hex.slice(0, 32));
}

/**
 * Visite en cours du visiteur, ou nouvelle visite : après 30 minutes d'inactivité, ou
 * quand il revient par une autre source (nouvelle campagne, autre réseau).
 */
async function resolveSession(
	db: D1Like,
	event: AnalyticsEvent,
	now: Date
): Promise<{ attributes: SessionAttributes; isNew: boolean; device: DeviceDetails | null }> {
	const last = await db
		.prepare(
			`SELECT session, created_at, landing_path, referrer, source, channel, utm_medium,
			        utm_campaign, utm_term, utm_content, click_network,
			        brand, model, os_version, screen, language
			 FROM analytics_events
			 WHERE visitor = ? AND site_id = ? AND day = ?
			 ORDER BY created_at DESC, id DESC
			 LIMIT 1`
		)
		.bind(event.visitor, event.siteId, utcDay(now))
		.first<SessionAttributes & DeviceDetails & { created_at: number }>();

	const attribution = event.attribution;
	const newSource = attribution?.source ?? null;
	const sourceChanged =
		last !== null && newSource !== null && newSource !== 'Direct' && newSource !== last.source;
	const expired = last === null || now.getTime() - Number(last.created_at) > SESSION_TIMEOUT_MS;

	if (last && !expired && !sourceChanged) {
		const { created_at: _lastAt, brand, model, os_version, screen, language, ...attributes } = last;
		return { attributes, isNew: false, device: { brand, model, os_version, screen, language } };
	}

	const external = attribution && newSource !== null;
	return {
		isNew: true,
		device: null,
		attributes: {
			session: randomHex(12),
			landing_path: event.path,
			referrer: external ? attribution.referrer : null,
			source: external ? newSource : 'Direct',
			channel: external ? attribution.channel : 'direct',
			utm_medium: external ? attribution.utmMedium : null,
			utm_campaign: external ? attribution.utmCampaign : null,
			utm_term: external ? attribution.utmTerm : null,
			utm_content: external ? attribution.utmContent : null,
			click_network: external ? attribution.clickNetwork : null
		}
	};
}

export async function recordEvent(db: D1Like, event: AnalyticsEvent, now: Date): Promise<void> {
	const { attributes, isNew, device } = await resolveSession(db, event, now);
	const { geo, target } = event;
	const agent = {
		...event.agent,
		brand: event.agent.brand ?? device?.brand ?? null,
		model: event.agent.model ?? device?.model ?? null,
		osVersion: event.agent.osVersion ?? device?.os_version ?? null
	};
	const screen = event.screen ?? device?.screen ?? null;
	const language = event.language ?? device?.language ?? null;
	await db
		.prepare(
			`INSERT INTO analytics_events (
				site_id, day, created_at, visitor, session, type, pageview_id, path, page_id, entry,
				landing_path, referrer, source, channel, utm_medium, utm_campaign, utm_term, utm_content, click_network,
				country, region, city, local_hour, weekday,
				device, brand, model, browser, browser_version, os, os_version, screen, language,
				block_id, block_component, target_label, target_href, link_kind, goal
			) VALUES (${Array.from({ length: 39 }, () => '?').join(', ')})`
		)
		.bind(
			event.siteId,
			utcDay(now),
			now.getTime(),
			event.visitor,
			attributes.session,
			event.type,
			event.pageviewId,
			event.path,
			event.pageId,
			isNew && event.type === 'pageview' ? 1 : 0,
			attributes.landing_path,
			attributes.referrer,
			attributes.source,
			attributes.channel,
			attributes.utm_medium,
			attributes.utm_campaign,
			attributes.utm_term,
			attributes.utm_content,
			attributes.click_network,
			geo.country,
			geo.region,
			geo.city,
			geo.hour,
			geo.weekday,
			agent.device,
			agent.brand,
			agent.model,
			agent.browser,
			agent.browserVersion,
			agent.os,
			agent.osVersion,
			screen,
			language,
			target?.blockId ?? null,
			target?.blockComponent ?? null,
			target?.label ?? null,
			target?.href ?? null,
			target?.linkKind ?? null,
			event.goal
		)
		.run();
}

export type Engagement = {
	siteId: string;
	visitor: string;
	pageviewId: string;
	engagedMs: number | null;
	scrollPct: number | null;
	vitals: Partial<Record<VitalName, number>>;
};

/**
 * Temps passé, défilement et Core Web Vitals d'une page vue, envoyés quand le visiteur la
 * quitte ou masque l'onglet. Les valeurs sont cumulées : on garde la plus grande. Seul le
 * visiteur qui a vu la page peut la compléter (même empreinte du jour).
 */
export async function recordEngagement(db: D1Like, engagement: Engagement): Promise<void> {
	const { vitals } = engagement;
	const engagedMs = engagement.engagedMs === null ? null : Math.min(MAX_ENGAGED_MS, Math.round(engagement.engagedMs));
	const scrollPct = engagement.scrollPct === null ? null : Math.round(engagement.scrollPct);
	await db
		.prepare(
			`UPDATE analytics_events SET
				engaged_ms = MAX(COALESCE(engaged_ms, ?1), COALESCE(?1, engaged_ms)),
				scroll_pct = MAX(COALESCE(scroll_pct, ?2), COALESCE(?2, scroll_pct)),
				lcp = COALESCE(?, lcp),
				inp = COALESCE(?, inp),
				cls = COALESCE(?, cls),
				fcp = COALESCE(?, fcp),
				ttfb = COALESCE(?, ttfb)
			 WHERE pageview_id = ? AND site_id = ? AND visitor = ? AND type = 'pageview'`
		)
		.bind(
			engagedMs,
			scrollPct,
			vitals.lcp === undefined ? null : Math.round(vitals.lcp),
			vitals.inp === undefined ? null : Math.round(vitals.inp),
			vitals.cls ?? null,
			vitals.fcp === undefined ? null : Math.round(vitals.fcp),
			vitals.ttfb === undefined ? null : Math.round(vitals.ttfb),
			engagement.pageviewId,
			engagement.siteId,
			engagement.visitor
		)
		.run();
}

/**
 * Totalise par jour les journées sorties de la fenêtre détaillée, puis supprime leur
 * détail, les totaux de plus de 25 mois, les événements d'application de plus de 25 mois
 * (extension `appstats`, migration 0046) et les sels passés. Idempotent.
 */
export async function compactAnalytics(db: D1Like, today: string): Promise<void> {
	const rawCutoff = shiftDay(today, -(RAW_RETENTION_DAYS - 1));
	const pending = await db
		.prepare('SELECT 1 AS found FROM analytics_events WHERE day < ? LIMIT 1')
		.bind(rawCutoff)
		.first<{ found: number }>();

	if (pending) {
		await db
			.prepare(
				`INSERT OR REPLACE INTO analytics_daily
					(site_id, day, visitors, sessions, pageviews, clicks, conversions, contacts, bounces, converting, engaged_ms)
				 SELECT site_id, day, COUNT(DISTINCT visitor), COUNT(*), SUM(pv), SUM(clk), SUM(conv), SUM(ct),
				        SUM(${BOUNCE_SQL}), SUM(conv > 0 OR ct > 0), SUM(eng)
				 FROM (
					SELECT site_id, day, session, MAX(visitor) AS visitor, ${SESSION_AGGREGATES}
					FROM analytics_events
					WHERE day < ?
					GROUP BY site_id, day, session
				 )
				 GROUP BY site_id, day`
			)
			.bind(rawCutoff)
			.run();
		await db.prepare('DELETE FROM analytics_events WHERE day < ?').bind(rawCutoff).run();
	}

	await db
		.prepare('DELETE FROM analytics_daily WHERE day < ?')
		.bind(shiftDay(today, -DAILY_RETENTION_DAYS))
		.run();
	// Les sels d'abord : leur destruction ne doit dépendre d'aucune autre purge.
	await db.prepare('DELETE FROM analytics_salts WHERE day < ?').bind(today).run();
	await db
		.prepare('DELETE FROM app_events WHERE day < ?')
		.bind(shiftDay(today, -DAILY_RETENTION_DAYS))
		.run();
}
