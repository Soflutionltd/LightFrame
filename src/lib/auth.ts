/**
 * LIGHTFRAME - Better Auth Server Instance
 * Uses Cloudflare D1 via Kysely dialect
 */

import { waitUntil } from 'cloudflare:workers';
import { betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { emailOTP, jwt, username } from 'better-auth/plugins';
import { twoFactor } from 'better-auth/plugins/two-factor';
import { cimd } from '@better-auth/cimd';
import { mcp } from '@better-auth/mcp';
import { Kysely } from 'kysely';
import { D1Dialect } from 'kysely-d1';
import {
  EMAIL_VERIFICATION_OTP_TTL_SECONDS,
  isEmailConfigured,
  sendEmailVerificationCodeEmail,
  sendOtpEmail,
  sendPasswordChangedEmail,
  sendPasswordResetEmail
} from '#lib/server/email.js';
import {
  configuredSetupToken,
  extractSetupTokenFromCookieHeader,
  isSetupTokenAuthorized,
  markInstanceHasUsers,
  SETUP_TOKEN_HEADER
} from '#lib/server/first-run.js';
import { hashPassword, verifyPassword } from '#lib/server/password-hash.js';
import { RESET_LINK_TTL_SECONDS, resetLink } from '#lib/server/password-reset.js';
import { isLoginLocked, LOCK_MINUTES, LOGIN_LOCKED_CODE } from '#lib/server/security/events.js';
import { findInvitation } from '#lib/server/site-members.js';
import { transferSignupEmail } from '#lib/server/super-admin-transfer.js';
import { matchAndSyncTotpAuthenticator } from '#lib/server/totp-authenticators.js';
import { stripTrustDeviceCookie } from '#lib/server/two-factor-guard.js';
import { fetchClientMetadataResource } from '#lib/server/mcp/cimd-transport.js';
import { m } from '#lib/paraglide/messages.js';
import { isStrongPassword, MAX_PASSWORD, MIN_PASSWORD, WEAK_PASSWORD_CODE } from '#lib/utils/password-limits.js';
import {
  isValidUsername,
  MAX_USERNAME,
  MIN_USERNAME,
  normalizeUsername,
  validateUserIdentity
} from '#lib/utils/user-identity.js';
import {
  SESSION_IDLE_TIMEOUT_SECONDS,
  SESSION_REFRESH_INTERVAL_SECONDS
} from '#lib/utils/session-timeout.js';

/** Chemins de Better Auth qui enregistrent un nouveau mot de passe. */
const NEW_PASSWORD_PATHS = new Set(['/sign-up/email', '/change-password', '/reset-password']);

/** En-tête posé par la page d'invitation pour créer le compte invité. */
export const INVITATION_HEADER = 'x-lightframe-invitation';

const REGISTRATION_CLOSED_CODE = 'REGISTRATION_CLOSED';

/** Clé de signature des sessions et de chiffrement des secrets 2FA. */
function requireAuthSecret(env?: Record<string, unknown>): string {
  const secret = env?.BETTER_AUTH_SECRET;
  if (typeof secret !== 'string' || secret.length < 32) {
    // Sans elle, Better Auth retombe sur une clé par défaut publique.
    throw new Error(
      'BETTER_AUTH_SECRET manquant ou trop court (32 caractères minimum). ' +
        'Posez-le en secret Cloudflare : npx wrangler secret put BETTER_AUTH_SECRET'
    );
  }
  return secret;
}

/** Même règle que `isSiteInstance` (site-loader), lue directement dans l'env du Worker. */
function isSingleSiteInstance(env?: Record<string, unknown>): boolean {
  const slug = env?.SITE_SLUG;
  const mode = env?.SITE_MODE;
  return (typeof slug === 'string' && slug.trim() !== '') || mode === '1' || mode === 'true' || mode === true;
}

/** Adresse du serveur MCP du site : celle que les assistants appellent, et le destinataire de leurs jetons. */
export function mcpResourceUrl(origin: string): string {
  return `${origin.replace(/\/$/, '')}/mcp`;
}

/** Page où l'assistant envoie la personne pour qu'elle autorise la connexion. */
export const OAUTH_CONSENT_PATH = '/oauth/consent';

/** Résultat d'envoi OTP en cours par requête HTTP, pour faire remonter un vrai échec SMTP/Resend. */
const pendingOtpDeliveries = new WeakMap<Request, Promise<unknown>>();

/**
 * `origin` : adresse sous laquelle l'instance est appelée (adresse provisoire ou domaine relié).
 * Le serveur d'autorisation OAuth s'annonce sous cette adresse et lui lie ses jetons : une instance
 * d'authentification est donc créée par adresse (voir auth-instance.ts).
 */
export function createAuth(d1Database: D1Database, env: Record<string, unknown> | undefined, origin: string) {
  const db = new Kysely<any>({
    dialect: new D1Dialect({ database: d1Database })
  });
  const authSecret = requireAuthSecret(env);

  return betterAuth({
    appName: 'LightFrame',
    secret: authSecret,
    database: {
      db,
      type: 'sqlite'
    },
    baseURL: origin,
    basePath: '/api/auth',
    plugins: [
      twoFactor({
        issuer: 'LightFrame',
        otpOptions: {
          async sendOTP({ user, otp }, ctx) {
            const delivery = sendOtpEmail({
              to: user.email,
              otp,
              locale: (user as { locale?: unknown }).locale,
              env
            });
            if (ctx?.request) {
              pendingOtpDeliveries.set(
                ctx.request,
                delivery.then(
                  () => null,
                  (err) => err
                )
              );
            }
            await delivery;
          }
        }
      }),
      // Serveur d'autorisation OAuth 2.1 pour les assistants IA (Claude, ChatGPT, Cursor…).
      // Le module jwt signe leurs jetons ; son en-tête de session et sa route /token restent coupés.
      jwt({ disableSettingJwtHeader: true }),
      mcp({
        loginPage: isSingleSiteInstance(env) ? '/admin/login' : '/login',
        consentPage: OAUTH_CONSENT_PATH,
        resource: mcpResourceUrl(origin),
        // Cursor ne sait s'annoncer que par enregistrement dynamique (DCR) : il est ouvert, limité en
        // débit, et ne donne aucun accès sans l'accord de la personne sur la page de consentement.
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        clientRegistrationDefaultApplicationType: 'infer'
      }),
      // Connexion possible par identifiant (insensible à la casse) en plus de l'e-mail.
      username({
        minUsernameLength: MIN_USERNAME,
        maxUsernameLength: MAX_USERNAME,
        usernameValidator: (value) => isValidUsername(value)
      }),
      // Validation de l'adresse e-mail par code à 6 chiffres (haché en base, 3 essais max).
      emailOTP({
        otpLength: 6,
        expiresIn: EMAIL_VERIFICATION_OTP_TTL_SECONDS,
        allowedAttempts: 3,
        storeOTP: 'hashed',
        overrideDefaultEmailVerification: true,
        sendVerificationOnSignUp: true,
        disableSignUp: true,
        async sendVerificationOTP({ email, otp, type }) {
          if (type !== 'email-verification') return;
          if (!(await isEmailConfigured(env))) return;
          const row = await d1Database
            .prepare('SELECT emailVerified, locale FROM user WHERE lower(email) = ? LIMIT 1')
            .bind(email.toLowerCase())
            .first<{ emailVerified: number | null; locale: string | null }>()
            .catch(() => null);
          if (row?.emailVerified === 1) return;
          await sendEmailVerificationCodeEmail({
            to: email,
            otp,
            minutes: EMAIL_VERIFICATION_OTP_TTL_SECONDS / 60,
            origin,
            locale: row?.locale,
            env
          });
        }
      }),
      // Claude, Claude Code et ChatGPT s'identifient par un document de métadonnées (CIMD).
      cimd({ fetchClientMetadataResource, metadataProfile: 'mcp-2026-07-28' })
    ],
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      autoSignInAfterVerification: false
    },
    user: {
      // Langue de l'administration ; changée seulement par l'action du profil, qui la valide.
      additionalFields: {
        locale: { type: 'string', required: false, input: false },
        first_name: { type: 'string', required: false, input: true },
        last_name: { type: 'string', required: false, input: true }
      }
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: MIN_PASSWORD,
      maxPasswordLength: MAX_PASSWORD,
      // Calcul natif sur Cloudflare, même calcul en JavaScript sur celld (auto-hébergement).
      password: { hash: hashPassword, verify: verifyPassword },
      resetPasswordTokenExpiresIn: RESET_LINK_TTL_SECONDS,
      revokeSessionsOnPasswordReset: true,
      async sendResetPassword({ user, url, token }) {
        await sendPasswordResetEmail({
          to: user.email,
          link: resetLink(url, token),
          minutes: RESET_LINK_TTL_SECONDS / 60,
          locale: (user as { locale?: unknown }).locale,
          env
        });
      },
      async onPasswordReset({ user }) {
        // Le mot de passe est déjà changé : un échec d'envoi ne doit pas faire croire l'inverse.
        await sendPasswordChangedEmail({ to: user.email, locale: (user as { locale?: unknown }).locale, env }).catch((err) =>
          console.error('[password-reset] confirmation non envoyée', err)
        );
      }
    },
    // Demande et changement passent par /reset-password (Turnstile, limite d'envois), jamais en direct.
    // `/token` (module jwt) : les jetons des assistants sont remis par /oauth2/token, jamais par là.
    // Les routes `emailOTP` autres que la confirmation d'adresse à l'inscription restent coupées.
    disabledPaths: [
      '/request-password-reset',
      '/reset-password',
      '/token',
      '/sign-in/email-otp',
      '/email-otp/request-password-reset',
      '/email-otp/reset-password',
      '/forget-password/email-otp',
      '/email-otp/request-email-change',
      '/email-otp/change-email',
      '/email-otp/check-verification-otp'
    ],
    // Limiteur en base : en mémoire, chaque instance du Worker aurait son propre compteur.
    // Clé = adresse IP réelle (posée par Cloudflare) + chemin ; s'applique aussi en développement.
    rateLimit: {
      enabled: true,
      storage: 'database',
      window: 60,
      max: 100,
      customRules: {
        '/sign-in/*': { window: 60, max: 5 },
        '/two-factor/*': { window: 60, max: 5 },
        // Enregistrement ouvert aux assistants (Cursor) : chacun peut se déclarer, pas en rafale.
        '/oauth2/register': { window: 60, max: 5 },
        // Lue à chaque page de l'administration : pas d'écriture en base pour rien.
        '/get-session': false
      }
    },
    advanced: {
      // E-mails envoyés après la réponse : un compte existant ne répond pas plus lentement qu'un inconnu.
      backgroundTasks: { handler: waitUntil },
      // `x-forwarded-for` peut être forgé par le visiteur ; `cf-connecting-ip` est posé par Cloudflare.
      ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] }
    },
    hooks: {
      // Mot de passe deviné depuis plusieurs adresses IP : blocage par compte, en plus du limiteur par IP.
      before: createAuthMiddleware(async (ctx) => {
        // La double authentification TOTP est obligatoire : impossible de la couper ni d'activer l'e-mail seul.
        if (ctx.path === '/two-factor/disable') {
          throw new APIError('FORBIDDEN', {
            code: 'TWO_FACTOR_MANDATORY',
            message: m.auth_err_twofa_mandatory()
          });
        }
        // Un secret TOTP déjà créé ne se réaffiche jamais (pour un second appareil, on ajoute une application).
        if (ctx.path === '/two-factor/get-totp-uri') {
          throw new APIError('FORBIDDEN', {
            code: 'TOTP_SECRET_HIDDEN',
            message: m.auth_err_generic()
          });
        }
        if (ctx.path === '/two-factor/enable') {
          const method = (ctx.body as { method?: unknown } | undefined)?.method;
          if (method !== undefined && method !== 'totp') {
            throw new APIError('BAD_REQUEST', {
              code: 'TOTP_REQUIRED',
              message: m.auth_err_totp_mandatory()
            });
          }
        }
        // Ne jamais prétendre qu'un code e-mail a été envoyé si aucun transport e-mail n'est réglé.
        if (ctx.path === '/two-factor/send-otp' || ctx.path === '/email-otp/send-verification-otp') {
          if (ctx.path === '/email-otp/send-verification-otp') {
            const type = (ctx.body as { type?: unknown } | undefined)?.type;
            if (type !== 'email-verification') {
              throw new APIError('BAD_REQUEST', {
                code: 'INVALID_OTP_TYPE',
                message: m.auth_err_generic()
              });
            }
          }
          if (!(await isEmailConfigured(env))) {
            throw new APIError('SERVICE_UNAVAILABLE', {
              code: 'EMAIL_NOT_CONFIGURED',
              message: m.auth_code_send_failed()
            });
          }
        }
        // Aucun « appareil de confiance » : chaque connexion exige le code 2FA, même si le client envoie `trustDevice: true` ou un ancien cookie.
        if ((ctx.path === '/sign-in/email' || ctx.path === '/sign-in/username') && ctx.headers) {
          const cleaned = stripTrustDeviceCookie(ctx.headers.get('cookie'));
          if (cleaned) ctx.headers.set('cookie', cleaned);
          else ctx.headers.delete('cookie');
        }
        if (
          ctx.path === '/two-factor/verify-totp' ||
          ctx.path === '/two-factor/verify-otp' ||
          ctx.path === '/two-factor/verify-backup-code'
        ) {
          if (ctx.body && typeof ctx.body === 'object' && !Array.isArray(ctx.body)) {
            (ctx.body as Record<string, unknown>).trustDevice = false;
          }
        }
        // Multi-TOTP nommé : cherche le code parmi toutes les applications actives du compte avant Better Auth.
        if (ctx.path === '/two-factor/verify-totp') {
          const rawCode = (ctx.body as { code?: unknown } | undefined)?.code;
          if (typeof rawCode === 'string' && rawCode.trim()) {
            let userId: string | null = null;
            const tfCookie = ctx.context.createAuthCookie('two_factor');
            const signedTf = await ctx.getSignedCookie(tfCookie.name, ctx.context.secret);
            if (signedTf) {
              const verification = await d1Database
                .prepare('SELECT value, expiresAt FROM verification WHERE identifier = ? LIMIT 1')
                .bind(signedTf)
                .first<{ value: string; expiresAt: string }>();
              if (verification && Date.parse(verification.expiresAt) > Date.now()) {
                userId = verification.value;
              }
            }
            if (!userId) {
              const signedSession = await ctx.getSignedCookie(ctx.context.authCookies.sessionToken.name, ctx.context.secret);
              if (signedSession) {
                const sessionRow = await d1Database
                  .prepare('SELECT userId FROM session WHERE token = ? LIMIT 1')
                  .bind(signedSession)
                  .first<{ userId: string }>();
                if (sessionRow) userId = sessionRow.userId;
              }
            }
            if (userId) {
              await matchAndSyncTotpAuthenticator(d1Database, authSecret, userId, rawCode);
            }
          }
        }
        // Tout nouveau mot de passe suit les règles communes (password-limits.ts), même appelé en direct.
        if (NEW_PASSWORD_PATHS.has(ctx.path)) {
          const body = ctx.body as
            | {
                password?: unknown;
                newPassword?: unknown;
                username?: unknown;
                displayUsername?: unknown;
                first_name?: unknown;
                last_name?: unknown;
              }
            | undefined;
          if (ctx.path === '/sign-up/email') {
            const identity = validateUserIdentity({
              username: body?.displayUsername ?? body?.username,
              firstName: body?.first_name,
              lastName: body?.last_name
            });
            if (!identity.ok) {
              throw new APIError('BAD_REQUEST', {
                code: 'INVALID_USER_IDENTITY',
                message: identity.message
              });
            }
          }
          const candidate = ctx.path === '/sign-up/email' ? body?.password : body?.newPassword;
          if (typeof candidate === 'string' && !isStrongPassword(candidate)) {
            const tooLong = candidate.length > MAX_PASSWORD;
            throw new APIError('BAD_REQUEST', {
              code: tooLong ? 'PASSWORD_TOO_LONG' : WEAK_PASSWORD_CODE,
              message: tooLong
                ? m.auth_err_password_length({ min: MIN_PASSWORD, max: MAX_PASSWORD })
                : m.auth_err_password_rules({ min: MIN_PASSWORD })
            });
          }
          return;
        }
        if (ctx.path === '/sign-in/email') {
          const email: unknown = ctx.body?.email;
          if (typeof email === 'string' && email && (await isLoginLocked(d1Database, email))) {
            throw new APIError('TOO_MANY_REQUESTS', {
              code: LOGIN_LOCKED_CODE,
              message: m.auth_err_login_locked({ minutes: LOCK_MINUTES })
            });
          }
          return;
        }
        if (ctx.path === '/sign-in/username') {
          const rawUsername: unknown = ctx.body?.username;
          if (typeof rawUsername === 'string' && rawUsername.trim()) {
            const normalized = normalizeUsername(rawUsername);
            const matched = await d1Database
              .prepare('SELECT email FROM user WHERE lower(username) = ? LIMIT 1')
              .bind(normalized)
              .first<{ email: string }>()
              .catch(() => null);
            const lockKey = matched?.email ?? normalized;
            if (await isLoginLocked(d1Database, lockKey)) {
              throw new APIError('TOO_MANY_REQUESTS', {
                code: LOGIN_LOCKED_CODE,
                message: m.auth_err_login_locked({ minutes: LOCK_MINUTES })
              });
            }
          }
        }
      }),
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== '/two-factor/send-otp' || !ctx.request) return;
        const delivery = pendingOtpDeliveries.get(ctx.request);
        if (!delivery) return;
        pendingOtpDeliveries.delete(ctx.request);
        const failure = await delivery;
        if (failure) {
          console.error('[2fa-otp] échec envoi e-mail', failure);
          throw new APIError('BAD_GATEWAY', {
            code: 'EMAIL_SEND_FAILED',
            message: m.auth_code_send_failed()
          });
        }
      })
    },
    databaseHooks: {
      user: {
        create: {
          // Instance d'un seul site : seul le compte créé par /setup peut s'inscrire.
          // Les suivants arrivent par invitation ou par désignation comme super administrateur (jeton valable
          // pour cette adresse), jamais par inscription libre.
          before: async (user, context) => {
            const existing = await d1Database.prepare('SELECT 1 FROM user LIMIT 1').first();
            if (!existing) {
              const expectedSetupToken = configuredSetupToken(env);
              if (
                expectedSetupToken &&
                !isSetupTokenAuthorized({
                  expected: expectedSetupToken,
                  header: context?.headers?.get(SETUP_TOKEN_HEADER),
                  cookie: extractSetupTokenFromCookieHeader(context?.headers?.get('cookie'))
                })
              ) {
                throw new APIError('FORBIDDEN', {
                  code: 'SETUP_TOKEN_REQUIRED',
                  message: m.setup_err_token_invalid()
                });
              }
            }
            if (isSingleSiteInstance(env)) {
              const token = context?.headers?.get(INVITATION_HEADER) ?? '';
              const contentDb = (env?.CONTENT_DB as D1Database | undefined) ?? d1Database;
              const invitation = token ? await findInvitation(contentDb, token) : null;
              const email = user.email.toLowerCase();
              // Lien d'invitation, ou lien du remplaçant désigné comme super administrateur.
              const invited =
                (invitation !== null && invitation.email === email) ||
                (token !== '' && (await transferSignupEmail(contentDb, token)) === email);
              if (existing && !invited) {
                throw new APIError('FORBIDDEN', {
                  code: REGISTRATION_CLOSED_CODE,
                  message: m.auth_err_registration_closed()
                });
              }
            }
            markInstanceHasUsers();
            if (!(await isEmailConfigured(env))) {
              return { data: { ...user, emailVerified: true } };
            }
            return { data: user };
          }
        }
      }
    },
    session: {
      // Fenêtre glissante de 2 h : prolongée toutes les 10 min d'activité réelle, expirée après 2 h d'inactivité.
      expiresIn: SESSION_IDLE_TIMEOUT_SECONDS,
      updateAge: SESSION_REFRESH_INTERVAL_SECONDS,
      // Cache cookie signé court (60 s) : évite un aller-retour AUTH_DB sur chaque clic dans l'admin.
      cookieCache: {
        enabled: true,
        maxAge: 60
      }
    },
    // Self-host : on fait confiance à l'origine servie par l'instance elle-même
    // (n'importe quel domaine / sous-domaine pages.dev / domaine custom), plus le dev local.
    trustedOrigins: (request?: Request) => {
      const origins = ['http://localhost:5173'];
      try {
        if (request?.url) {
          const url = new URL(request.url);
          origins.push(`${url.protocol}//${url.host}`);
        }
      } catch {
        // requête sans URL exploitable : on garde les valeurs par défaut
      }
      return origins;
    }
  });
}

export type Auth = ReturnType<typeof createAuth>;
