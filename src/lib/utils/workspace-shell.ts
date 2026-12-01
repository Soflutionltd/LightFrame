/**
 * Routes under `/app/sites/[siteId]/…` (et `/admin/…` en mono-site) = layout site.
 * `/app/sites/new` stays in the workspace shell.
 */
export function isWorkspaceShellPath(pathname: string): boolean {
  const trimmed = pathname.replace(/\/+$/, '') || '/';
  // CMS mono-site sous /admin (hors login / 2FA)
  if (trimmed === '/admin' || trimmed.startsWith('/admin/')) {
    if (
      trimmed.startsWith('/admin/login') ||
      trimmed.startsWith('/admin/2fa') ||
      trimmed.startsWith('/admin/verify')
    ) {
      return false;
    }
    return false;
  }
  if (!trimmed.startsWith('/app/sites/')) return true;
  const rest = trimmed.slice('/app/sites/'.length);
  const first = rest.split('/').filter(Boolean)[0] ?? '';
  return first === 'new' || first === '';
}
