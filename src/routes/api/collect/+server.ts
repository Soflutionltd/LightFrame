/**
 * LIGHTFRAME - Collecte des statistiques de fréquentation (public, sans cookie).
 *
 * Reçoit les pages vues, les clics, les envois de formulaire et l'engagement de chaque page
 * (temps, défilement, Core Web Vitals), envoyés par `navigator.sendBeacon` depuis le site
 * publié. Rien n'est lu ni écrit sur l'appareil du visiteur ; l'IP sert seulement à
 * calculer l'empreinte du jour et n'est jamais enregistrée.
 */
import { waitUntil } from 'cloudflare:workers';
import { error } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import {
	attribute,
	isBot,
	linkKind,
	maskContactDetails,
	normalizeLanguage,
	sanitizeHref,
	screenSize,
	utcDay
} from '#lib/server/analytics/classify.js';
import { requestGeo, visitorContext } from '#lib/server/analytics/context.js';
import { compactAnalytics, recordEngagement, recordEvent } from '#lib/server/analytics/store.js';

const MAX_BODY_BYTES = 4096;

const optionalText = (max: number) => z.string().max(max).optional();
const optionalNumber = (min: number, max: number) => z.number().finite().min(min).max(max).optional();

const payloadSchema = z.object({
	s: z.string().min(1).max(64),
	t: z.enum(['pageview', 'click', 'form', 'engage']),
	u: z.string().min(1).max(2048),
	i: z.string().regex(/^[a-z0-9]{8,32}$/).optional(),
	r: optionalText(2048),
	p: optionalText(64),
	b: optionalText(64),
	c: optionalText(64),
	l: optionalText(200),
	h: optionalText(2048),
	sw: z.number().int().optional(),
	sh: z.number().int().optional(),
	lg: optionalText(35),
	md: optionalText(60),
	pv: optionalText(30),
	e: optionalNumber(0, 24 * 3600 * 1000),
	d: optionalNumber(0, 100),
	v: z
		.object({
			lcp: optionalNumber(0, 120_000),
			inp: optionalNumber(0, 60_000),
			cls: optionalNumber(0, 100),
			fcp: optionalNumber(0, 120_000),
			ttfb: optionalNumber(0, 120_000)
		})
		.optional()
});

function clean(value: string | undefined, max: number): string | null {
	const trimmed = value?.replace(/\s+/g, ' ').trim() ?? '';
	return trimmed === '' ? null : trimmed.slice(0, max);
}

const accepted = () => new Response(null, { status: 204 });

export const POST: RequestHandler = async ({ request, url, getClientAddress }) => {
	const db = getServerD1();
	if (!db) return accepted();

	const origin = request.headers.get('origin');
	if (origin !== null && origin !== url.origin) error(403, 'Cross-origin event');
	if (request.headers.get('sec-fetch-site') === 'cross-site') error(403, 'Cross-origin event');

	const userAgent = request.headers.get('user-agent') ?? '';
	if (isBot(userAgent)) return accepted();

	const body = await request.text();
	if (body.length > MAX_BODY_BYTES) error(413, 'Payload too large');

	let json: unknown;
	try {
		json = JSON.parse(body);
	} catch {
		error(400, 'Invalid JSON');
	}
	const parsed = payloadSchema.safeParse(json);
	if (!parsed.success) error(400, 'Invalid payload');
	const payload = parsed.data;

	let pageUrl: URL;
	try {
		pageUrl = new URL(payload.u);
	} catch {
		error(400, 'Invalid page URL');
	}
	if (pageUrl.host !== url.host) error(400, 'Page URL from another host');

	const site = await db
		.prepare('SELECT id FROM sites WHERE id = ?')
		.bind(payload.s)
		.first<{ id: string }>();
	if (!site) error(404, 'Unknown site');

	const now = new Date();
	const context = await visitorContext(db, {
		siteId: site.id,
		ip: getClientAddress(),
		userAgent,
		cf: requestGeo(request),
		now,
		hints: { model: clean(payload.md, 60), platformVersion: clean(payload.pv, 30) }
	});

	let write: Promise<void>;
	if (payload.t === 'engage') {
		if (!payload.i) error(400, 'Missing page view id');
		write = recordEngagement(db, {
			siteId: site.id,
			visitor: context.visitor,
			pageviewId: payload.i,
			engagedMs: payload.e ?? null,
			scrollPct: payload.d ?? null,
			vitals: payload.v ?? {}
		});
	} else {
		const href = payload.h ? sanitizeHref(payload.h, url.hostname) : null;
		const label = clean(payload.l ? maskContactDetails(payload.l) : undefined, 80);
		write = recordEvent(
			db,
			{
				siteId: site.id,
				type: payload.t,
				path: pageUrl.pathname.slice(0, 300),
				pageId: clean(payload.p, 64),
				pageviewId: payload.i ?? null,
				visitor: context.visitor,
				attribution: payload.t === 'pageview' ? attribute(pageUrl, payload.r ?? '', url.hostname) : null,
				geo: context.geo,
				agent: context.agent,
				screen: screenSize(payload.sw, payload.sh),
				language: normalizeLanguage(payload.lg),
				target:
					payload.t === 'pageview'
						? null
						: {
								blockId: clean(payload.b, 64),
								blockComponent: clean(payload.c, 64),
								label,
								href,
								linkKind: payload.t === 'click' ? linkKind(href) : null
							},
				goal: null
			},
			now
		);
	}

	const task = write.then(() => (context.isNewDay ? compactAnalytics(db, utcDay(now)) : undefined));
	waitUntil(task);

	return accepted();
};
