/**
 * LIGHTFRAME — Admin mono-site style WordPress (/admin/…)
 */
import { isSiteInstance, resolveAdminPrimarySite } from '#lib/server/site-loader.js';

const AUTH_PREFIXES = ['/admin/login', '/admin/2fa-setup', '/admin/verify', '/admin/hub-connect'];

export function isAdminAuthPath(pathname: string): boolean {
	return AUTH_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Chemins CMS sous /admin (hors login / 2FA). */
export function isAdminCmsPath(pathname: string): boolean {
	if (pathname !== '/admin' && !pathname.startsWith('/admin/')) return false;
	return !isAdminAuthPath(pathname);
}

/**
 * Réécrit /admin(/…) → /app/sites/{id}(/…) pour l’instance mono-site.
 * Retourne null si pas mono-site ou site introuvable.
 */
export async function monoAdminInternalPath(
	pathname: string
): Promise<string | null> {
	if (!isSiteInstance()) return null;
	if (!isAdminCmsPath(pathname)) return null;
	const site = await resolveAdminPrimarySite();
	if (!site) return null;
	const rest =
		pathname === '/admin' || pathname === '/admin/' ? '' : pathname.slice('/admin'.length);
	return `/app/sites/${site.id}${rest}`;
}

/** /app/sites/{id}/foo → /admin/foo (URL canonique mono-site). */
export function appSitePathToAdmin(pathname: string): string | null {
	const m = pathname.match(/^\/app\/sites\/([^/]+)(\/.*)?$/);
	if (!m) return null;
	if (m[1] === 'new') return null;
	return `/admin${m[2] ?? ''}` || '/admin';
}
