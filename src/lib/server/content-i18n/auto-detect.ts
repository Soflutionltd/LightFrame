/**
 * LIGHTFRAME — Redirection automatique par langue du navigateur (`Accept-Language`).
 *
 * Quand un administrateur active la redirection automatique :
 * - Un visiteur anglophone arrivant sur `/` (site principal en français avec `en` activé) est
 *   redirigé en `302` vers `/en` (avec `Cache-Control: private, no-store`).
 * - Les robots SEO (Googlebot, Bingbot, Applebot…) ne sont jamais redirigés afin de préserver
 *   l'indexation canonique de la langue principale.
 * - Un clic manuel dans le sélecteur de langue pose le cookie `lf_lang=<code>` (via `?lf_lang=xx`
 *   intercepté en `302` propre sans paramètre) pour empêcher toute boucle de redirection.
 */
import { contentLangOf, isLocalizablePath } from '#lib/content-i18n/lang.js';
import type { D1Like } from '#lib/db/d1-adapter.js';
import { isSiteLanguage, resolveSiteSettings, type SiteLanguage } from '#lib/utils/site-settings.js';

export const LANG_PREF_COOKIE = 'lf_lang';
export const LANG_PREF_QUERY = 'lf_lang';
export const LANG_PREF_MAX_AGE = 60 * 60 * 24 * 365;

const BOT_UA_PATTERN =
	/bot|crawler|spider|slurp|mediapartners|bingpreview|facebookexternalhit|twitterbot|linkedinbot|slackbot|discordbot|whatsapp|telegrambot|applebot|duckduckbot|yandex|baiduspider|semrush|ahrefs|mj12bot|gptbot|claudebot|perplexitybot|oai-searchbot|lighthouse|pagespeed|headlesschrome|curl\/|wget\//i;

export function isBotUserAgent(userAgent: string | null | undefined): boolean {
	if (!userAgent) return false;
	return BOT_UA_PATTERN.test(userAgent);
}

/** Extrait la valeur du cookie `lf_lang` si présente et valide. */
export function readLangPrefCookie(cookieHeader: string | null | undefined): SiteLanguage | null {
	if (!cookieHeader) return null;
	for (const part of cookieHeader.split(';')) {
		const [rawName, ...rest] = part.split('=');
		if (rawName?.trim() !== LANG_PREF_COOKIE) continue;
		const value = rest.join('=').trim().toLowerCase();
		if (isSiteLanguage(value)) return value;
	}
	return null;
}

/**
 * Parse un en-tête `Accept-Language` (`en-GB,en;q=0.9,fr-FR;q=0.8`) en liste de codes primaires
 * (`['en', 'fr']`) triés par priorité `q` décroissante.
 */
export function parseAcceptLanguage(header: string | null | undefined): string[] {
	if (!header) return [];
	const entries: Array<{ lang: string; q: number; order: number }> = [];
	for (const [index, part] of header.split(',').entries()) {
		const segments = part.trim().split(';');
		const rawTag = segments[0]?.trim().toLowerCase() ?? '';
		if (!rawTag || rawTag === '*') continue;
		let primary = rawTag.split(/[-_]/)[0];
		if (!primary || !/^[a-z]{2,3}$/.test(primary)) continue;
		if (primary === 'no') primary = 'nb';
		let q = 1;
		for (const param of segments.slice(1)) {
			const [k, v] = param.trim().split('=');
			if (k?.trim().toLowerCase() === 'q' && v) {
				const parsed = Number(v.trim());
				if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) q = parsed;
			}
		}
		if (q === 0) continue;
		entries.push({ lang: primary, q, order: index });
	}
	entries.sort((a, b) => b.q - a.q || a.order - b.order);
	const seen = new Set<string>();
	const ordered: string[] = [];
	for (const entry of entries) {
		if (!seen.has(entry.lang)) {
			seen.add(entry.lang);
			ordered.push(entry.lang);
		}
	}
	return ordered;
}

export interface AutoRedirectInput {
	pathname: string;
	search: string;
	method: string;
	accept: string | null;
	userAgent: string | null;
	acceptLanguage: string | null;
	cookieHeader: string | null;
	mainLang: SiteLanguage;
	languages: readonly SiteLanguage[];
	translationEnabled: boolean;
	autoDetectLanguage: boolean;
}

function prefixPath(lang: string, pathname: string, search: string): string {
	const base = pathname === '/' ? `/${lang}` : `/${lang}${pathname}`;
	return `${base}${search}`;
}

/**
 * Retourne l'URL locale de redirection (`/<lang>...`) si la requête doit être redirigée
 * automatiquement, sinon `null`.
 */
export function pickAutoRedirectTarget(input: AutoRedirectInput): string | null {
	if (input.method !== 'GET') return null;
	if (!(input.accept ?? '').includes('text/html')) return null;
	if (!input.translationEnabled || !input.autoDetectLanguage || input.languages.length === 0) return null;
	if (!isLocalizablePath(input.pathname) || contentLangOf(input.pathname)) return null;
	if (isBotUserAgent(input.userAgent)) return null;

	const cookiePref = readLangPrefCookie(input.cookieHeader);
	if (cookiePref) {
		if (cookiePref === input.mainLang) return null;
		if (input.languages.includes(cookiePref)) {
			return prefixPath(cookiePref, input.pathname, input.search);
		}
	}

	const preferred = parseAcceptLanguage(input.acceptLanguage);
	for (const lang of preferred) {
		if (lang === input.mainLang) return null;
		if ((input.languages as readonly string[]).includes(lang)) {
			return prefixPath(lang, input.pathname, input.search);
		}
	}
	return null;
}

/** Construit un en-tête `Set-Cookie` pour mémoriser le choix manuel de langue du visiteur. */
export function formatLangPrefCookie(lang: SiteLanguage, secure: boolean): string {
	return `${LANG_PREF_COOKIE}=${lang}; Path=/; Max-Age=${LANG_PREF_MAX_AGE}; SameSite=Lax${secure ? '; Secure' : ''}`;
}

/**
 * Intercepte un clic manuel portant `?lf_lang=<code>`, pose le cookie `lf_lang` et renvoie une
 * redirection `302` propre vers la même URL débarrassée du paramètre de requête.
 */
export function handleManualLangPick(url: URL): Response | null {
	if (!isLocalizablePath(url.pathname)) return null;
	const chosen = url.searchParams.get(LANG_PREF_QUERY)?.trim().toLowerCase() ?? '';
	if (!chosen || !isSiteLanguage(chosen)) return null;
	const clean = new URL(url.toString());
	clean.searchParams.delete(LANG_PREF_QUERY);
	const location = clean.pathname + clean.search;
	return new Response(null, {
		status: 302,
		headers: {
			location,
			'set-cookie': formatLangPrefCookie(chosen, url.protocol === 'https:'),
			'cache-control': 'private, no-store'
		}
	});
}

export interface SiteAutoLangSettings {
	mainLang: SiteLanguage;
	languages: SiteLanguage[];
	translationEnabled: boolean;
	autoDetectLanguage: boolean;
}

const SITE_AUTO_LANG_TTL_MS = 15_000;
let cachedSiteSettings: { at: number; value: SiteAutoLangSettings | null } | null = null;

/** Invalide le petit cache en RAM des réglages de langue (après modification dans Réglages). */
export function clearSiteAutoLangCache(): void {
	cachedSiteSettings = null;
}

/** Lit les réglages de langue du site mono-instance (cache mémoire 15 s). */
export async function loadPrimarySiteAutoLang(db: D1Like | null): Promise<SiteAutoLangSettings | null> {
	if (!db) return null;
	const now = Date.now();
	if (cachedSiteSettings && now - cachedSiteSettings.at < SITE_AUTO_LANG_TTL_MS) {
		return cachedSiteSettings.value;
	}
	try {
		const row = await db.prepare('SELECT settings FROM sites ORDER BY created_at ASC LIMIT 1').first<{ settings: string | null }>();
		if (!row) {
			cachedSiteSettings = { at: now, value: null };
			return null;
		}
		const parsed = row.settings ? JSON.parse(row.settings) : {};
		const resolved = resolveSiteSettings(parsed);
		const value: SiteAutoLangSettings = {
			mainLang: resolved.language,
			languages: resolved.languages,
			translationEnabled: resolved.translationEnabled,
			autoDetectLanguage: resolved.autoDetectLanguage
		};
		cachedSiteSettings = { at: now, value };
		return value;
	} catch {
		return null;
	}
}
