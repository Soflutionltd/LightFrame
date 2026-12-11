/**
 * LIGHTFRAME - Server Hooks
 * Better Auth handler + Security headers + garde mono-site /admin + journal de sécurité
 */

import { contentLangOf, isLocalizablePath, stripLangPrefix } from '#lib/content-i18n/lang.js';
import {
  handleManualLangPick,
  loadPrimarySiteAutoLang,
  pickAutoRedirectTarget
} from '#lib/server/content-i18n/auto-detect.js';
import type { Handle, HandleServerError } from '@sveltejs/kit/hooks';
import type { RequestEvent } from '@sveltejs/kit';
import { isHttpError, json, redirect } from '@sveltejs/kit';
import { env, waitUntil } from 'cloudflare:workers';
import { building, version } from '$app/env';
import type { D1Like } from '#lib/db/d1-adapter.js';
import { getServerD1 } from '#lib/db/server.js';
import type { getAuth } from '#lib/server/auth-instance.js';
import { hasSessionCookie } from '#lib/server/session-cookie.js';
import { authenticateMobileAccessToken, extractMobileBearer } from '#lib/server/mobile/sessions.js';
import { isCrossSiteFormForbidden } from '#lib/server/csrf.js';
import { rememberAccountLocale } from '#lib/server/i18n.js';
import { m } from '#lib/paraglide/messages.js';
import { paraglideMiddleware } from '#lib/paraglide/server.js';
import { cookieMaxAge, cookieName, type Locale } from '#lib/paraglide/runtime.js';
import { companionRedirect } from '#lib/server/domain-watch.js';
import { liveHostname } from '#lib/server/domains.js';
import { isSiteInstance, resolveAdminPrimarySite } from '#lib/server/site-loader.js';
import { runInBackground } from '#lib/server/platform.js';
import { recordSiteError } from '#lib/server/site-errors.js';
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
import { hasAnyUser, shouldRedirectToFirstRunSetup } from '#lib/server/first-run.js';
import { isTwoFactorSatisfied } from '#lib/server/two-factor-guard.js';
import {
  classifyAppActivity,
  classifyAuthActivity,
  recordMemberActivity,
  touchMemberActivity
} from '#lib/server/member-activity.js';
import { recordSecurityEvent, requestContext, securityDb, type RequestContext } from '#lib/server/security/events.js';
import { classifyProbe, noteProbe } from '#lib/server/security/probes.js';
import { isAdminChromePath } from '#lib/utils/admin-chrome.js';
import { registerPageRoom } from '#lib/server/collab/page-room.js';
import { isPageRoomPath, openPageRoom } from '#lib/server/collab/rooms.js';
import { isSiteRoomPath, openSiteRoom } from '#lib/server/collab/site-rooms.js';
import { toStaticHtml } from '#lib/utils/static-render.js';
import { matchPublicCache, matchStoredPage, storePublicPage } from '#lib/server/public-cache.js';
import { serverTimingHeader, startTiming, timed } from '#lib/server/timing.js';
import siteRuntime from 'virtual:lf-site-runtime';

// Le Durable Object des pages (exporté par `_worker.js`) trouve ici son implémentation.
registerPageRoom();
/** Requête interne du Durable Object, qui ne sert qu'à charger ce fichier dans son isolat. */
const ROOM_BOOT_PATH = '/api/internal/room-boot';
import type { SecurityEventKind } from '#lib/types/security.js';

type SessionUser = { id: string; email: string; twoFactorEnabled?: boolean | null; locale?: string | null };

/** Origines autorisées à encadrer un aperçu public par jeton signé (MCP Apps : Claude, Cursor). */
const MCP_APP_FRAME_ANCESTORS =
  "frame-ancestors 'self' https://claude.ai https://*.claudemcpcontent.com https://*.anthropic.com vscode-webview: cursor:";

function applySecurityHeaders(response: Response, event: RequestEvent, preview = false, previewToken = false): Response {
  if (isProvisionalHost(event.url.hostname)) response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  if (previewToken) {
    // Aperçu public signé sans session admin : encadrable par l'éditeur et les panneaux MCP Apps.
    response.headers.set('Content-Security-Policy', MCP_APP_FRAME_ANCESTORS);
  } else if (preview) {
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

async function requestLoginIdentifier(db: D1Like, request: Request): Promise<string | null> {
  if (Number(request.headers.get('content-length') ?? 0) > 16_384) return null;
  try {
    const body: unknown = await request.clone().json();
    const record = body as { email?: unknown; username?: unknown } | null;
    if (typeof record?.email === 'string' && record.email.trim()) {
      return record.email.slice(0, 254);
    }
    if (typeof record?.username === 'string' && record.username.trim()) {
      const normalized = record.username.trim().toLowerCase().slice(0, 254);
      const matched = await db
        .prepare('SELECT email FROM user WHERE lower(username) = ? LIMIT 1')
        .bind(normalized)
        .first<{ email: string }>()
        .catch(() => null);
      return matched?.email ?? normalized;
    }
    return null;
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
  const isAudited = AUDITED_AUTH_PATHS.includes(authPath);
  const isSignOut = authPath === '/sign-out';
  if (!db || event.request.method !== 'POST' || (!isAudited && !isSignOut)) {
    return applySecurityHeaders(await svelteKitHandler({ event, resolve, auth, building }), event);
  }
  const context = requestContext(event);
  const email = isSignOut || authPathNeedsSession(authPath) ? null : await requestLoginIdentifier(db, event.request);
  const before =
    isSignOut || authPathNeedsSession(authPath)
      ? await auth.api.getSession({ headers: event.request.headers }).catch(() => null)
      : null;
  const beforeUser = (before?.user ?? null) as SessionUser | null;

  const response = await svelteKitHandler({ event, resolve, auth, building });
  const body = await responseJson(response);
  const enablingTwoFactor = Boolean(beforeUser && beforeUser.twoFactorEnabled !== true);
  const bodyUser = (body?.user ?? null) as SessionUser | null;
  const user = bodyUser ?? beforeUser;

  if (isAudited) {
    const kind = classifyAuthResponse({
      authPath,
      status: response.status,
      body,
      enablingTwoFactor
    });
    if (kind) {
      logInBackground(logEvent(db, kind, context, { userId: user?.id, email: user?.email ?? email }));
    }
  }

  const activity = classifyAuthActivity({
    authPath,
    status: response.status,
    body,
    enablingTwoFactor
  });
  if (activity && user?.id) {
    logInBackground(recordMemberActivity(db, user.id, activity));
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

  if (isSiteInstance() && !event.isDataRequest) {
    const target = companionRedirect(event.url, await liveHostname(getServerD1()));
    if (target) {
      const status = event.request.method === 'GET' || event.request.method === 'HEAD' ? 301 : 308;
      return applySecurityHeaders(new Response(null, { status, headers: { location: target } }), event);
    }
  }

  // Choix manuel dans le sélecteur de langue (`?lf_lang=fr`) : pose le cookie et nettoie l'URL.
  if (event.request.method === 'GET' && event.url.searchParams.has('lf_lang')) {
    const picked = handleManualLangPick(event.url);
    if (picked) return applySecurityHeaders(picked, event);
  }

  // Redirection automatique par langue du navigateur (`Accept-Language`) avant le cache HTML public.
  if (
    isSiteInstance() &&
    event.request.method === 'GET' &&
    !contentLang &&
    isLocalizablePath(event.url.pathname) &&
    !hasSessionCookie(event.request) &&
    !(event.request.headers.get('cookie') ?? '').includes('lf_preview')
  ) {
    const autoLang = await loadPrimarySiteAutoLang(getServerD1());
    if (autoLang?.autoDetectLanguage) {
      const target = pickAutoRedirectTarget({
        pathname: event.url.pathname,
        search: event.url.search,
        method: event.request.method,
        accept: event.request.headers.get('accept'),
        userAgent: event.request.headers.get('user-agent'),
        acceptLanguage: event.request.headers.get('accept-language'),
        cookieHeader: event.request.headers.get('cookie'),
        mainLang: autoLang.mainLang,
        languages: autoLang.languages,
        translationEnabled: autoLang.translationEnabled,
        autoDetectLanguage: autoLang.autoDetectLanguage
      });
      if (target) {
        return applySecurityHeaders(
          new Response(null, {
            status: 302,
            headers: { location: target, 'cache-control': 'private, no-store', vary: 'Accept-Language, Cookie' }
          }),
          event
        );
      }
    }
  }

  // Visiteur sans session : la page vient du cache si elle y est (vidé à chaque changement de contenu).
  const cached = await matchPublicCache(event.request, event.url, version);
  if (cached) return cached;
  // Sinon de la base du site : une requête au lieu du rendu complet. La version du contenu lue ici
  // accompagne la page rendue, qui n'est rangée que sous elle.
  const stored = await matchStoredPage(getServerD1(), event.request, event.url, version);
  if (stored.response) return stored.response;
  event.locals.lfPageGeneration = stored.generation ?? undefined;

  // L'authentification n'est chargée que pour ses propres routes ou pour une requête qui porte un
  // cookie de session : un visiteur anonyme (ou un robot) ne paie ni son code ni sa mise en route.
  const authRoute = event.url.pathname.startsWith('/api/auth');
  const auth = authRoute || hasSessionCookie(event.request)
    ? (await import('#lib/server/auth-instance.js')).getAuth(event.url.origin)
    : null;

  let refreshedSessionCookies: string[] = [];

  if (auth) {
    // Let Better Auth handle all /api/auth/* routes
    if (authRoute) {
      return paraglideMiddleware(event.request, () => handleAuthRequest(event, resolve, auth));
    }

    // Populate session for other routes and forward any sliding-window cookie refresh.
    try {
      const result = await auth.api.getSession({
        headers: event.request.headers,
        returnHeaders: true
      });
      if (result.response) {
        (event.locals as any).session = result.response.session;
        (event.locals as any).user = result.response.user;
      }
      if (result.headers) {
        const list = result.headers.getSetCookie?.() ?? [];
        if (list.length > 0) {
          refreshedSessionCookies = list;
        } else {
          const single = result.headers.get('set-cookie');
          if (single) refreshedSessionCookies = [single];
        }
      }
    } catch {
      // No session
    }
  }

  // Authentification par jeton d'appareil mobile (`Authorization: Bearer lfm_...`) sur les routes `/api/*`.
  if (
    !(event.locals as { user?: SessionUser }).user &&
    event.url.pathname.startsWith('/api/') &&
    !authRoute &&
    !event.url.pathname.startsWith('/api/v1/') &&
    env.AUTH_DB
  ) {
    const mobileToken = extractMobileBearer(event.request);
    if (mobileToken) {
      const mobileAuth = await authenticateMobileAccessToken(env.AUTH_DB, mobileToken).catch(() => null);
      if (mobileAuth) {
        (event.locals as any).user = mobileAuth.user;
        event.locals.mobileDeviceId = mobileAuth.deviceId;
      }
    }
  }

  const user = (event.locals as { user?: SessionUser }).user;
  if (user) {
    rememberAccountLocale(event.request, user.locale);
    if (refreshedSessionCookies.length > 0 && env.AUTH_DB) {
      logInBackground(touchMemberActivity(env.AUTH_DB, user.id));
    }
  }
  if (isPageRoomPath(event.url.pathname) || isSiteRoomPath(event.url.pathname)) {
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
  const response = await paraglideMiddleware(event.request, ({ locale }) => handleLocalized(event, resolve, user, locale));
  if (refreshedSessionCookies.length === 0 || response.status === 101) return response;
  const withCookies = new Response(response.body, response);
  for (const cookie of refreshedSessionCookies) {
    withCookies.headers.append('set-cookie', cookie);
  }
  return withCookies;
};

async function roomResponse(event: RequestEvent): Promise<Response> {
  try {
    const response = await (isSiteRoomPath(event.url.pathname) ? openSiteRoom(event) : openPageRoom(event));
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

  // Première installation : tant qu'aucun compte n'existe en base, guider toute visite page vers `/setup`.
  if (
    !user &&
    isPageRequest &&
    event.request.method === 'GET' &&
    shouldRedirectToFirstRunSetup(pathname) &&
    env.AUTH_DB &&
    !(await hasAnyUser(env.AUTH_DB, { useCache: true }))
  ) {
    throw redirect(303, '/setup');
  }

  // Double authentification TOTP obligatoire, imposée ici et pas seulement par l'interface.
  if (user && requiresTwoFactor(pathname, mono)) {
    const satisfied = await isTwoFactorSatisfied(env.AUTH_DB, user, { useCache: true });
    if (!satisfied) {
      const db = securityDb();
      if (db) logInBackground(logEvent(db, 'twofa_required', requestContext(event), { userId: user.id, email: user.email }));
      if (isPageRequest && event.request.method === 'GET') throw redirect(303, '/admin/2fa-setup');
      // Réponse propre au compte : jamais gardée par un cache intermédiaire.
      return applySecurityHeaders(
        json({ message: m.auth_err_twofa_required() }, { status: 403, headers: { 'cache-control': 'no-store' } }),
        event
      );
    }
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
  // Membre connecté visitant une page publique (hors iframe d'aperçu) : reste visible dans la présence du site.
  const injectPublicPresence = Boolean(mono && user && user.twoFactorEnabled === true && !event.locals.lfPreview);
  // Mode de l'instance et identifiant mono-site inscrits dans la page : le hook `reroute` du navigateur les lit sans appel réseau.
  const instanceMode = `data-lf-instance="${mono ? 'site' : 'product'}"`;
  const rawMonoSiteId = adminChrome && mono && user ? (event.params as { siteId?: string }).siteId : undefined;
  const monoSiteAttr = rawMonoSiteId && /^[a-zA-Z0-9_-]+$/.test(rawMonoSiteId) ? ` data-lf-site-id="${rawMonoSiteId}"` : '';
  let response = await resolve(event, {
    // Sans hydratation, aucun module n'est préchargé ; sinon, le réglage par défaut de SvelteKit.
    preload: ({ type }) => type === 'css' || (type === 'js' && !event.locals.lfStatic),
    transformPageChunk: adminChrome
      ? ({ html }) => html.replace('<html lang="fr"', `<html lang="${locale}" data-lf-admin ${instanceMode}${monoSiteAttr}`)
      : ({ html, done }) => {
          publicHtml += html;
          if (!done) return '';
          const lang = event.locals.siteLang;
          let page = publicHtml.replace('<html lang="fr"', `<html lang="${lang && /^[a-z]{2}$/.test(lang) ? lang : 'fr'}" ${instanceMode}`);
          if (event.locals.lfStatic) {
            try {
              page = toStaticHtml(page, siteRuntime);
              servedStatic = true;
            } catch (err) {
              // Page restée hydratée plutôt qu'à moitié nettoyée.
              console.error('[static] page servie hydratée', err);
            }
          }
          if (injectPublicPresence && page.includes('</body>')) {
            page = page.replace('</body>', '<script src="/api/presence/client.js" defer></script></body>');
          }
          return page;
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

  if (user?.id && env.AUTH_DB) {
    const appActivity = classifyAppActivity({ pathname, method: event.request.method, status: response.status });
    if (appActivity) {
      logInBackground(recordMemberActivity(env.AUTH_DB, user.id, appActivity));
    }
  }

  const secured = applySecurityHeaders(response, event, Boolean(event.locals.lfPreview), Boolean(event.locals.lfPreviewToken));
  // Seule une page statique (ou une 404 publique courte) servie à un visiteur sans session entre dans le cache.
  const canCacheNotFound = mono && response.status === 404 && !event.locals.lfPreview && !event.locals.lfPreviewToken;
  if ((!servedStatic && !canCacheNotFound) || user) return secured;
  return storePublicPage(
    getServerD1(),
    event.request,
    event.url,
    version,
    event.locals.lfPageGeneration ?? null,
    secured,
    Date.now(),
    { cacheNotFound: canCacheNotFound }
  );
}

/** Journalise automatiquement toute erreur serveur inattendue (5xx) dans `site_errors`. */
export const handleError: HandleServerError = async ({ kind, error, event }) => {
  const status =
    kind === 'framework'
      ? error.status
      : kind === 'unknown'
        ? 500
        : 0;
  if (status >= 500) {
    const d1 = getServerD1();
    if (d1) {
      const paramSiteId = (event.params as { siteId?: string }).siteId ?? null;
      const errMessage =
        error instanceof Error
          ? error.message
          : typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string'
            ? error.message
            : String(error || 'Internal server error');
      const errStack = error instanceof Error ? error.stack ?? null : null;
      runInBackground(
        (async () => {
          const siteId = paramSiteId ?? (await resolveAdminPrimarySite())?.id ?? null;
          if (!siteId) return;
          await recordSiteError(d1, {
            siteId,
            source: 'server',
            level: 'error',
            statusCode: status,
            path: event.url.pathname,
            message: errMessage,
            stack: errStack,
            context: { method: event.request.method, kind }
          });
        })().catch(() => undefined)
      );
    }
  }
  return { message: 'Internal Error' };
};
