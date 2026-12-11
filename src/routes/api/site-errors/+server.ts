/**
 * LIGHTFRAME — Point d'ingestion léger pour les erreurs navigateur et Workers satellites.
 *
 * Sécurité :
 *  - accepte uniquement des requêtes du même domaine (Origin/Referer vérifié) ou une assertion signée
 *    `X-LightFrame-Assertion` (pour un Worker satellite),
 *  - taille de corps bornée (8 Ko max) et limitation de débit en mémoire,
 *  - jamais de fuite d'informations serveur dans la réponse.
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { LINKED_ASSERTION_HEADER, verifyLinkedAssertion } from '#lib/server/linked-assertion.js';
import { getEnvString } from '#lib/server/platform.js';
import { recordSiteError, type SiteErrorLevel, type SiteErrorSource } from '#lib/server/site-errors.js';
import { resolveAdminPrimarySite } from '#lib/server/site-loader.js';

const MAX_BODY_BYTES = 8_192;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 30;
const buckets = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(key: string): boolean {
	const now = Date.now();
	const entry = buckets.get(key);
	if (!entry || entry.resetAt <= now) {
		buckets.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
		if (buckets.size > 500) {
			for (const [k, v] of buckets) {
				if (v.resetAt <= now) buckets.delete(k);
			}
		}
		return true;
	}
	if (entry.count >= RATE_MAX_REQUESTS) return false;
	entry.count += 1;
	return true;
}

function isSameOriginRequest(request: Request, url: URL): boolean {
	const origin = request.headers.get('origin');
	if (origin) return origin === url.origin;
	const referer = request.headers.get('referer');
	if (!referer) return false;
	try {
		return new URL(referer).origin === url.origin;
	} catch {
		return false;
	}
}

export const POST: RequestHandler = async ({ request, url, getClientAddress }) => {
	const d1 = getServerD1();
	if (!d1) return json({ ok: false }, { status: 503 });

	const ip = (() => {
		try {
			return getClientAddress();
		} catch {
			return 'unknown';
		}
	})();
	if (!checkRateLimit(ip)) {
		return json({ ok: false, error: 'Too many error reports.' }, { status: 429 });
	}

	const rawAssertion = request.headers.get(LINKED_ASSERTION_HEADER);
	let siteIdFromAssertion: string | null = null;
	if (rawAssertion) {
		const secret = getEnvString('BETTER_AUTH_SECRET');
		const verified = secret ? await verifyLinkedAssertion(rawAssertion, secret) : null;
		if (!verified) return json({ ok: false, error: 'Invalid assertion.' }, { status: 401 });
		siteIdFromAssertion = verified.siteId;
	} else if (!isSameOriginRequest(request, url)) {
		return json({ ok: false, error: 'Cross-origin error reports are not accepted.' }, { status: 403 });
	}

	const contentLength = Number(request.headers.get('content-length') ?? 0);
	if (contentLength > MAX_BODY_BYTES) {
		return json({ ok: false, error: 'Payload too large.' }, { status: 413 });
	}

	const rawText = await request.text();
	if (rawText.length > MAX_BODY_BYTES) {
		return json({ ok: false, error: 'Payload too large.' }, { status: 413 });
	}

	let body: unknown;
	try {
		body = JSON.parse(rawText);
	} catch {
		return json({ ok: false, error: 'Invalid JSON.' }, { status: 400 });
	}
	if (!body || typeof body !== 'object' || Array.isArray(body)) {
		return json({ ok: false, error: 'Object expected.' }, { status: 400 });
	}

	const payload = body as Record<string, unknown>;
	const message = typeof payload.message === 'string' ? payload.message.trim() : '';
	if (!message) {
		return json({ ok: false, error: 'Message required.' }, { status: 400 });
	}

	const primarySite = siteIdFromAssertion ? null : await resolveAdminPrimarySite();
	const siteId = siteIdFromAssertion ?? primarySite?.id ?? null;
	if (!siteId) {
		return json({ ok: false, error: 'No site resolved.' }, { status: 404 });
	}

	const source: SiteErrorSource =
		siteIdFromAssertion || payload.source === 'satellite' ? 'satellite' : 'client';
	const level: SiteErrorLevel = payload.level === 'warning' ? 'warning' : 'error';

	await recordSiteError(d1, {
		siteId,
		source,
		level,
		statusCode: typeof payload.statusCode === 'number' ? payload.statusCode : null,
		path: typeof payload.path === 'string' ? payload.path : '/',
		message,
		stack: typeof payload.stack === 'string' ? payload.stack : null,
		context:
			payload.context && typeof payload.context === 'object' && !Array.isArray(payload.context)
				? (payload.context as Record<string, unknown>)
				: null
	});

	return json({ ok: true }, { status: 202, headers: { 'cache-control': 'no-store' } });
};
