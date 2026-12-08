/**
 * Routes rendered with the admin look (glass, black accent).
 * Public site pages keep the original tokens, so their links, text and focus rings never change.
 */
const ADMIN_PREFIXES = ['/app', '/admin', '/login', '/signup', '/reset-password', '/callback', '/setup', '/invitation', '/super-admin', '/lf-design', '/lf-speed'];

export function isAdminChromePath(pathname: string): boolean {
	return ADMIN_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}
