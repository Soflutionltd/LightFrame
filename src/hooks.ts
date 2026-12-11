/**
 * LIGHTFRAME — Hooks isomorphes
 * Mono-site : /admin/… sert le CMS du site (comme wp-admin), sans UUID dans l’URL.
 * Site multilingue : /en/… sert la même page dans une langue secondaire.
 * Instance sans site : la racine sert la vitrine produit, qui a sa propre route.
 */
import type { Reroute } from '@sveltejs/kit/hooks';
import { contentLangOf, stripLangPrefix } from '#lib/content-i18n/lang.js';
import { PRODUCT_LANDING_ROUTE } from '#lib/utils/product-landing.js';

const AUTH_PREFIXES = ['/admin/login', '/admin/2fa-setup', '/admin/verify', '/admin/hub-connect'];

function isAdminAuthPath(pathname: string): boolean {
	return AUTH_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Mode de l'instance, fixé par sa configuration : lu une fois, puis gardé en mémoire. */
let isProductInstance: boolean | undefined;

/** Identifiant du site unique en mode mono-site : évite un aller-retour réseau sur chaque clic dans `/admin`. */
let monoSiteId: string | undefined;

const SAFE_SITE_ID = /^[a-zA-Z0-9_-]+$/;

/** Dans le navigateur, le serveur a inscrit le mode sur `<html data-lf-instance>`. */
function instanceModeOfPage(): boolean | undefined {
	if (typeof document === 'undefined') return undefined;
	const mode = document.documentElement.dataset.lfInstance;
	if (mode === 'product') return true;
	if (mode === 'site') return false;
	return undefined;
}

/** Dans le navigateur, le serveur inscrit l'identifiant du site sur `<html data-lf-site-id>` pour l'admin mono-site. */
function monoSiteIdOfPage(): string | undefined {
	if (typeof document === 'undefined') return undefined;
	const id = document.documentElement.dataset.lfSiteId;
	return id && SAFE_SITE_ID.test(id) ? id : undefined;
}

function rewriteMonoAdminPath(siteId: string, pathname: string): string {
	const rest = pathname === '/admin' || pathname === '/admin/' ? '' : pathname.slice('/admin'.length);
	return `/app/sites/${siteId}${rest}`;
}

function extractSiteIdFromInternalPath(pathname: string): string | undefined {
	const match = pathname.match(/^\/app\/sites\/([^/]+)(?:\/|$)/);
	const candidate = match?.[1];
	return candidate && candidate !== 'new' && SAFE_SITE_ID.test(candidate) ? candidate : undefined;
}

async function readIsProductInstance(url: URL, fetch: typeof globalThis.fetch): Promise<boolean | undefined> {
	isProductInstance ??= instanceModeOfPage();
	if (isProductInstance !== undefined) return isProductInstance;
	try {
		const res = await fetch(new URL('/api/internal/instance-mode', url));
		if (!res.ok) return undefined;
		const mode = (await res.json()) as { siteInstance?: boolean };
		if (typeof mode.siteInstance !== 'boolean') return undefined;
		isProductInstance = !mode.siteInstance;
		return isProductInstance;
	} catch {
		// Mode illisible : la route racine répond elle-même par une erreur claire.
		return undefined;
	}
}

export const reroute: Reroute = async ({ url, fetch }) => {
	// Site public dans une langue secondaire : même route que la langue principale ; la langue est
	// relue dans l'adresse d'origine par le serveur (locals.contentLang).
	const pathname = contentLangOf(url.pathname) ? stripLangPrefix(url.pathname) : url.pathname;
	if (pathname === '/') return (await readIsProductInstance(url, fetch)) ? PRODUCT_LANDING_ROUTE : pathname;
	if (pathname !== url.pathname) return pathname;
	if (pathname !== '/admin' && !pathname.startsWith('/admin/')) return;
	if (isAdminAuthPath(pathname)) return;

	// Instance produit (multi-sites) : `/admin` ne se réécrit jamais en `/app/sites/{id}`.
	isProductInstance ??= instanceModeOfPage();
	if (isProductInstance === true) return;

	monoSiteId ??= monoSiteIdOfPage();
	if (monoSiteId) return rewriteMonoAdminPath(monoSiteId, pathname);

	try {
		const api = new URL('/api/internal/mono-admin-path', url);
		api.searchParams.set('pathname', pathname);
		const res = await fetch(api);
		if (!res.ok) return;
		const data = (await res.json()) as { pathname?: string | null };
		if (data.pathname) {
			const extracted = extractSiteIdFromInternalPath(data.pathname);
			if (extracted) monoSiteId = extracted;
			return data.pathname;
		}
	} catch {
		// Instance produit ou API indisponible → pas de rewrite
	}
};
