/**
 * LIGHTFRAME - Server Hooks
 * Better Auth handler + Security headers + garde mono-site /admin + journal de sécurité
 */

import { contentLangOf, stripLangPrefix } from '#lib/content-i18n/lang.js';
import type { Handle } from '@sveltejs/kit/hooks';
import type { RequestEvent } from '@sveltejs/kit';
import { isHttpError, json, redirect } from '@sveltejs/kit';
import { waitUntil } from 'cloudflare:workers';
import { building, version } from '$app/env';
import type { D1Like } from '#lib/db/d1-adapter.js';
import { getServerD1 } from '#lib/db/server.js';
import type { getAuth } from '#lib/server/auth-instance.js';
import { hasSessionCookie } from '#lib/server/session-cookie.js';
import { isCrossSiteFormForbidden } from '#lib/server/csrf.js';
import { rememberAccountLocale } from '#lib/server/i18n.js';
import { m } from '#lib/paraglide/messages.js';
import { paraglideMiddleware } from '#lib/paraglide/server.js';
import { cookieMaxAge, cookieName, type Locale } from '#lib/paraglide/runtime.js';
import { companionRedirect } from '#lib/server/domain-watch.js';
import { liveHostname } from '#lib/server/domains.js';
import { isSiteInstance } from '#lib/server/site-loader.js';
import { appSitePathToAdmin, isAdminAuthPath, isAdminCmsPath } from '#lib/server/mono-admin.js';
import { redirectNotFound } from '#lib/server/seo-redirects.js';
import { isProvisionalHost } from '#lib/server/seo.js';
import {
  AUDITED_AUTH_PATHS,
  authPathNeedsSession,
  classifyAppResponse,
  classifyAuthResponse,
  requiresTwoFactor
} from '#lib/server/security/audit.js';
import { recordSecurityEvent, requestContext, securityDb, type RequestContext } from '#lib/server/security/events.js';
import { classifyProbe, noteProbe } from '#lib/server/security/probes.js';
import { isAdminChromePath } from '#lib/utils/admin-chrome.js';
import { registerPageRoom } from '#lib/server/collab/page-room.js';
import { isPageRoomPath, openPageRoom } from '#lib/server/collab/rooms.js';
import { toStaticHtml } from '#lib/utils/static-render.js';
import { matchPublicCache, storePublicCache } from '#lib/server/public-cache.js';
import { serverTimingHeader, startTiming, timed } from '#lib/server/timing.js';
import siteRuntime from 'virtual:lf-site-runtime';

// Le Durable Object des pages (exporté par `_worker.js`) trouve ici son implémentation.
registerPageRoom();
/** Requête interne du Durable Object, qui ne sert qu'à charger ce fichier dans son isolat. */
const ROOM_BOOT_PATH = '/api/internal/room-boot';
import type { SecurityEventKind } from '#lib/types/security.js';

type SessionUser = { id: string; email: string; twoFactorEnabled?: boolean | null; locale?: string | null };

function applySecurityHeaders(response: Response, event: RequestEvent, preview = false): Response {
  if (isProvisionalHost(event.url.hostname)) response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  if (preview) {
    // L'éditeur affiche l'aperçu dans un cadre de la même origine.
    response.headers.set('X-Frame-Options', 'SAMEORIGIN');
    response.headers.set('Content-Security-Policy', "frame-ancestors 'self'");
  } else {
    response.headers.set('X-Frame-Options', 'DENY');
  }
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  response.headers.set('X-XSS-Protection', '1; mode=block');
  return response;
}

/** Écriture du journal après la réponse : une panne du journal ne bloque jamais une requête. */
function logInBackground(task: Promise<void>): void {
  waitUntil(task.catch((err) => console.error('[security] journal non écrit', err)));
}

async function logEvent(
  db: D1Like,
  kind: SecurityEventKind,
  context: RequestContext,
  who: { userId?: string | null; email?: string | null; siteId?: string | null }
): Promise<void> {
  let userId = who.userId ?? null;
  // Échec de connexion : rattaché au compte visé, pour apparaître dans le journal de son site.
  if (!userId && who.email) {
    const row = await db
      .prepare('SELECT id FROM user WHERE email = ?')
      .bind(who.email.trim().toLowerCase())
      .first<{ id: string }>();
    userId = row?.id ?? null;
  }
  await recordSecurityEvent(db, { kind, context, userId, email: who.email, siteId: who.siteId });
}

async function requestEmail(request: Request): Promise<string | null> {
  if (Number(request.headers.get('content-length') ?? 0) > 16_384) return null;
  try {
    const body: unknown = await request.clone().json();
    const email = (body as { email?: unknown } | null)?.email;
    return typeof email === 'string' ? email.slice(0, 254) : null;
  } catch {
    return null;
  }
}

async function responseJson(response: Response): Promise<Record<string, unknown> | null> {
  if (!(response.headers.get('content-type') ?? '').includes('application/json')) return null;
  try {
    const body: unknown = await response.clone().json();
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function probeResponse(event: RequestEvent): Response | null {
  const category = classifyProbe(event.url.pathname);
  if (!category) return null;
  const db = securityDb();
  const flush = db ? noteProbe(db, category, requestContext(event)) : null;
  if (flush) logInBackground(flush);
  // Pas de PHP ni de WordPress ici : réponse sèche, sans rendu de page ni redirection SEO.
  return applySecurityHeaders(
    new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } }),
    event
  );
}

async function handleAuthRequest(
  event: RequestEvent,
  resolve: Parameters<Handle>[0]['resolve'],
  auth: NonNullable<ReturnType<typeof getAuth>>
): Promise<Response> {
  const { svelteKitHandler } = await import('better-auth/svelte-kit');
  const authPath = event.url.pathname.slice('/api/auth'.length);
  const db = securityDb();
  if (!db || event.request.method !== 'POST' || !AUDITED_AUTH_PATHS.includes(authPath)) {
    return applySecurityHeaders(await svelteKitHandler({ event, resolve, auth, building }), event);
  }
  const context = requestContext(event);
  const email = authPathNeedsSession(authPath) ? null : await requestEmail(event.request);
  const before = authPathNeedsSession(authPath)
    ? await auth.api.getSession({ headers: event.request.headers }).catch(() => null)
    : null;
  const beforeUser = (before?.user ?? null) as SessionUser | null;

  const response = await svelteKitHandler({ event, resolve, auth, building });
  const body = await responseJson(response);
  const kind = classifyAuthResponse({
    authPath,
    status: response.status,
    body,
    enablingTwoFactor: Boolean(beforeUser && beforeUser.twoFactorEnabled !== true)
  });
  if (kind) {
    const bodyUser = (body?.user ?? null) as SessionUser | null;
    const user = bodyUser ?? beforeUser;
    logInBackground(logEvent(db, kind, context, { userId: user?.id, email: user?.email ?? email }));
  }
  return applySecurityHeaders(response, event);
}

/**
 * Mesure le temps passé côté serveur et le rend dans `Server-Timing`, sur une adresse provisoire ou
 * à un membre connecté seulement : un visiteur du site en ligne ne le reçoit pas.
 */
export const handle: Handle = async (input) => {
  if (building) return input.resolve(input.event);

  const timing = startTiming();
  const response = await timed(timing, async () => handleRequest(input));
  const { event } = input;
  const shown = isProvisionalHost(event.url.hostname) || Boolean((event.locals as { user?: SessionUser }).user);
  // Une connexion WebSocket acceptée se renvoie telle quelle.
  if (!shown || response.status === 101) return response;
  // Une réponse venue du cache a des en-têtes figés : elle est recopiée pour recevoir le sien.
  const measured = new Response(response.body, response);
  measured.headers.set('Server-Timing', serverTimingHeader(timing));
  return measured;
};

const handleRequest: Handle = async ({ event, resolve }) => {
  if (isCrossSiteFormForbidden(event.request, event.url)) {
    return new Response(`Cross-site ${event.request.method} form submissions are forbidden`, { status: 403 });
  }

  if (event.url.pathname === ROOM_BOOT_PATH) return new Response(null, { status: 204 });

  // Adresse publique dans une langue secondaire (`/en/contact`) : la route est celle de `/contact`,
  // réécrite par src/hooks.ts ; la langue et l'adresse sans préfixe restent lisibles par les pages.
  const contentLang = contentLangOf(event.url.pathname);
  if (contentLang) {
    event.locals.contentLang = contentLang;
    event.locals.unprefixedPath = stripLangPrefix(event.url.pathname) + event.url.search;
  }

  const probe = probeResponse(event);
  if (probe) return probe;

  if (isSiteInstance()) {
    const target = companionRedirect(event.url, await liveHostname(getServerD1()));
    if (target) {
      const status = event.request.method === 'GET' || event.request.method === 'HEAD' ? 301 : 308;
      return applySecurityHeaders(new Response(null, { status, headers: { location: target } }), event);
    }
  }

  // Visiteur sans session : la page vient du cache si elle y est (vidé à chaque changement de contenu).
  const cached = await matchPublicCache(event.request, event.url, version);
  if (cached) return cached;

  // L'authentification n'est chargée que pour ses propres routes ou pour une requête qui porte un
  // cookie de session : un visiteur anonyme (ou un robot) ne paie ni son code ni sa mise en route.
  const authRoute = event.url.pathname.startsWith('/api/auth');
  const auth = authRoute || hasSessionCookie(event.request)
    ? (await import('#lib/server/auth-instance.js')).getAuth(event.url.origin)
    : null;

  if (auth) {
    // Let Better Auth handle all /api/auth/* routes
    if (authRoute) {
      return paraglideMiddleware(event.request, () => handleAuthRequest(event, resolve, auth));
    }

    // Populate session for other routes
    try {
      const session = await auth.api.getSession({
        headers: event.request.headers,
      });
      if (session) {
        (event.locals as any).session = session.session;
        (event.locals as any).user = session.user;
      }
    } catch {
      // No session
    }
  }

  const user = (event.locals as { user?: SessionUser }).user;
  if (user) rememberAccountLocale(event.request, user.locale);
  if (isPageRoomPath(event.url.pathname)) {
    // Une connexion WebSocket acceptée se renvoie telle quelle : la recopier ou toucher à ses en-têtes la casse.
    const upgraded: { response?: Response } = {};
    const answer = await paraglideMiddleware(event.request, async () => {
      const response = await roomResponse(event);
      if (response.status !== 101) return response;
      upgraded.response = response;
      return new Response(null, { status: 204 });
    });
    return upgraded.response ?? answer;
  }
  return paraglideMiddleware(event.request, ({ locale }) => handleLocalized(event, resolve, user, locale));
};

async function roomResponse(event: RequestEvent): Promise<Response> {
  try {
    const response = await openPageRoom(event);
    return response.status === 101 ? response : applySecurityHeaders(response, event);
  } catch (err) {
    if (isHttpError(err)) return applySecurityHeaders(json({ message: err.body.message }, { status: err.status }), event);
    throw err;
  }
}

async function handleLocalized(
  event: RequestEvent,
  resolve: Parameters<Handle>[0]['resolve'],
  user: SessionUser | undefined,
  locale: Locale
): Promise<Response> {
  const pathname = event.url.pathname;
  const mono = isSiteInstance();
  const isPageRequest =
    event.isDataRequest || (event.request.headers.get('accept') ?? '').includes('text/html');

  // Double authentification obligatoire, imposée ici et pas seulement par l'interface.
  if (user && user.twoFactorEnabled !== true && requiresTwoFactor(pathname, mono)) {
    const db = securityDb();
    if (db) logInBackground(logEvent(db, 'twofa_required', requestContext(event), { userId: user.id, email: user.email }));
    if (isPageRequest && event.request.method === 'GET') throw redirect(303, '/admin/2fa-setup');
    return applySecurityHeaders(
      json({ message: m.auth_err_twofa_required() }, { status: 403 }),
      event
    );
  }

  if (mono) {
    // CMS /admin sans session → login
    if (isAdminCmsPath(pathname) && !user) {
      throw redirect(303, '/admin/login');
    }
    // Ancien lien /app sans session : la page de connexion plutôt qu’une erreur 401
    // (les points d’API JSON sous /app gardent leur 401).
    if (!user && isPageRequest && (pathname === '/app' || pathname.startsWith('/app/'))) {
      throw redirect(303, '/admin/login');
    }
    // URL canonique : pas d’UUID dans la barre d’adresse
    if (user) {
      if (pathname === '/app' || pathname === '/app/') {
        throw redirect(303, '/admin');
      }
      const clean = appSitePathToAdmin(pathname);
      if (clean) throw redirect(303, clean + event.url.search);
    }
    // Inscriptions fermées en mono (cf. auth.ts) : pas de formulaire sans issue.
    if (pathname === '/signup' || pathname.startsWith('/signup/')) {
      throw redirect(303, user ? '/admin' : '/admin/login');
    }
    // Login à la racine /admin en mono → /admin/login (le CMS prend /admin)
    if ((pathname === '/admin' || pathname === '/admin/') && !user) {
      throw redirect(303, '/admin/login');
    }
    if (pathname === '/admin/login' && user) {
      throw redirect(303, '/admin');
    }
  } else if (isAdminAuthPath(pathname) && pathname.startsWith('/admin/login') && user) {
    throw redirect(303, '/app');
  }

  const adminChrome = isAdminChromePath(pathname);
  // Le navigateur relit la langue dans ce cookie : il doit dire la même chose que le serveur.
  if (adminChrome && event.cookies.get(cookieName) !== locale) {
    event.cookies.set(cookieName, locale, {
      path: '/',
      maxAge: cookieMaxAge,
      httpOnly: false,
      sameSite: 'lax',
      secure: event.url.protocol === 'https:'
    });
  }

  // Page publique : rendue d'un bloc, pour pouvoir la servir sans hydratation (`locals.lfStatic`,
  // décidé par le chargement de la page).
  let publicHtml = '';
  let servedStatic = false;
  // Mode de l'instance inscrit dans la page : le hook `reroute` du navigateur le lit sans appel réseau.
  const instanceMode = `data-lf-instance="${isSiteInstance() ? 'site' : 'product'}"`;
  let response = await resolve(event, {
    // Sans hydratation, aucun module n'est préchargé ; sinon, le réglage par défaut de SvelteKit.
    preload: ({ type }) => type === 'css' || (type === 'js' && !event.locals.lfStatic),
    transformPageChunk: adminChrome
      ? ({ html }) => html.replace('<html lang="fr"', `<html lang="${locale}" data-lf-admin ${instanceMode}`)
      : ({ html, done }) => {
          publicHtml += html;
          if (!done) return '';
          const lang = event.locals.siteLang;
          const page = publicHtml.replace('<html lang="fr"', `<html lang="${lang && /^[a-z]{2}$/.test(lang) ? lang : 'fr'}" ${instanceMode}`);
          if (!event.locals.lfStatic) return page;
          try {
            const staticPage = toStaticHtml(page, siteRuntime);
            servedStatic = true;
            return staticPage;
          } catch (err) {
            // Page restée hydratée plutôt qu'à moitié nettoyée.
            console.error('[static] page servie hydratée', err);
            return page;
          }
        }
  });
  if (mono && response.status === 404 && !event.locals.lfPreview) {
    response = (await redirectNotFound(event)) ?? response;
  }

  const kind = classifyAppResponse({ pathname, method: event.request.method, status: response.status });
  const db = kind ? securityDb() : null;
  if (kind && db) {
    const siteId = (event.params as { siteId?: string }).siteId ?? null;
    logInBackground(logEvent(db, kind, requestContext(event), { userId: user?.id, email: user?.email, siteId }));
  }

  const secured = applySecurityHeaders(response, event, Boolean(event.locals.lfPreview));
  // Seule une page servie sans hydratation à un visiteur sans session entre dans le cache.
  return servedStatic && !user ? storePublicCache(event.request, event.url, version, secured) : secured;
}
