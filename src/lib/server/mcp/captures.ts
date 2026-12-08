/**
 * LIGHTFRAME — Captures d'écran d'un brouillon pour un assistant IA.
 *
 * Un navigateur côté Cloudflare (liaison `BROWSER`) ouvre la page en aperçu et en rend une image :
 * l'assistant voit ce qu'il a écrit, même sans navigateur à lui. Le temps de navigateur est
 * facturé, d'où un plafond par site et par heure (table `assistant_captures`).
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import { PREVIEW_COOKIE } from '#lib/server/preview.js';
import { BARE_PARAM } from '#lib/utils/preview-protocol.js';

export const CAPTURES_PER_HOUR = 60;
/** Au-delà, l'image est trop lourde pour une réponse d'outil : l'assistant redemande le haut de page seul. */
export const MAX_CAPTURE_BYTES = 1_500_000;

const KEPT_MS = 48 * 60 * 60 * 1000;
const NAVIGATION_TIMEOUT_MS = 20_000;

export type CaptureScreen = 'desktop' | 'tablet' | 'phone';

const VIEWPORTS: Record<CaptureScreen, { width: number; height: number; isMobile: boolean; hasTouch: boolean }> = {
	desktop: { width: 1280, height: 800, isMobile: false, hasTouch: false },
	tablet: { width: 768, height: 1024, isMobile: true, hasTouch: true },
	phone: { width: 375, height: 812, isMobile: true, hasTouch: true }
};

const hourOf = (now: Date) => `${now.toISOString().slice(0, 13)}:00:00.000Z`;

/**
 * Réserve `wanted` captures sur l'heure en cours. Rend `false`, sans rien réserver, si le site
 * dépasserait son plafond.
 */
export async function reserveCaptures(db: D1Like, siteId: string, wanted: number, now = new Date()): Promise<boolean> {
	const hour = hourOf(now);
	await db.prepare('DELETE FROM assistant_captures WHERE hour < ?1').bind(hourOf(new Date(now.getTime() - KEPT_MS))).run();
	if (wanted > CAPTURES_PER_HOUR) return false;
	// Une seule requête : deux appels simultanés ne peuvent pas lire le même compteur et dépasser le plafond.
	const reserved = (await db
		.prepare(
			'INSERT INTO assistant_captures (site_id, hour, taken) VALUES (?1, ?2, ?3) ON CONFLICT (site_id, hour) DO UPDATE SET taken = taken + ?3 WHERE taken + ?3 <= ?4'
		)
		.bind(siteId, hour, wanted, CAPTURES_PER_HOUR)
		.run()) as { meta?: { changes?: number }; changes?: number | bigint };
	// Lignes touchées : `meta.changes` sur D1, `changes` sur SQLite.
	return Number(reserved.meta?.changes ?? reserved.changes ?? 0) === 1;
}

/** Ce qu'on demande au navigateur de la liaison `BROWSER`. */
export interface CaptureBrowser {
	quickAction(action: 'screenshot', options: BrowserRunScreenshotOptions): Promise<Response>;
}

export type CaptureOutcome = { ok: true; data: string; mimeType: 'image/jpeg' } | { ok: false; reason: string; limited?: true };

/** Le forfait Cloudflare du site a atteint sa limite de navigateur : inutile d'insister. */
export const PLAN_LIMIT_REASON =
	'the Cloudflare plan of this site reached its browser limit (free plan: one screenshot every 10 seconds, 10 minutes a day). Use preview_url and do not retry now';

function toBase64(bytes: Uint8Array): string {
	let binary = '';
	const step = 0x8000;
	for (let index = 0; index < bytes.length; index += step) binary += String.fromCharCode(...bytes.subarray(index, index + step));
	return btoa(binary);
}

/**
 * Image JPEG d'une page du site en aperçu. `previewToken` entre par le cookie d'aperçu, comme le
 * ferait le lien : le navigateur voit les brouillons de ce site, et de lui seul.
 */
export async function capturePage(
	browser: CaptureBrowser,
	input: { origin: string; path: string; previewToken: string; screen: CaptureScreen; fullPage: boolean }
): Promise<CaptureOutcome> {
	const response = await browser.quickAction('screenshot', {
		// Sans la barre de l'aperçu ni son cadre : l'image montre la page entière, comme un visiteur la verra.
		url: `${input.origin}${input.path}?${BARE_PARAM}=1`,
		cookies: [{ name: PREVIEW_COOKIE, value: input.previewToken, url: input.origin, path: '/', httpOnly: true, sameSite: 'Lax' }],
		viewport: VIEWPORTS[input.screen],
		gotoOptions: { waitUntil: 'networkidle2', timeout: NAVIGATION_TIMEOUT_MS },
		// L'assistant rappelle l'outil juste après une écriture : jamais l'image d'avant.
		cacheTTL: 0,
		// Fait défiler la page avant la prise de vue, pour que les images chargées à l'approche soient là.
		scrollPage: input.fullPage,
		screenshotOptions: { type: 'jpeg', quality: 70, fullPage: input.fullPage }
	});
	if (response.status === 429) return { ok: false, reason: PLAN_LIMIT_REASON, limited: true };
	if (!response.ok) return { ok: false, reason: `the browser answered ${response.status}` };
	const bytes = new Uint8Array(await response.arrayBuffer());
	if (bytes.byteLength > MAX_CAPTURE_BYTES) {
		return { ok: false, reason: input.fullPage ? 'the full page is too heavy for one image: call again with full_page false' : 'the image is too heavy' };
	}
	return { ok: true, data: toBase64(bytes), mimeType: 'image/jpeg' };
}
