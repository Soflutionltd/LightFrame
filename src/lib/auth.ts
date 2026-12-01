/**
 * LIGHTFRAME - Better Auth Server Instance
 * Uses Cloudflare D1 via Kysely dialect
 */

import { waitUntil } from 'cloudflare:workers';
import { betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { jwt } from 'better-auth/plugins';
import { twoFactor } from 'better-auth/plugins/two-factor';
import { cimd } from '@better-auth/cimd';
import { mcp } from '@better-auth/mcp';
import { Kysely } from 'kysely';
import { D1Dialect } from 'kysely-d1';
import { sendOtpEmail, sendPasswordChangedEmail, sendPasswordResetEmail } from '#lib/server/email.js';
import { RESET_LINK_TTL_SECONDS, resetLink } from '#lib/server/password-reset.js';
import { isLoginLocked, LOCK_MINUTES, LOGIN_LOCKED_CODE } from '#lib/server/security/events.js';
import { findInvitation } from '#lib/server/site-members.js';
import { fetchClientMetadataResource } from '#lib/server/mcp/cimd-transport.js';
import { m } from '#lib/paraglide/messages.js';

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

/**
 * `origin` : adresse sous laquelle l'instance est appelée (adresse provisoire ou domaine relié).
 * Le serveur d'autorisation OAuth s'annonce sous cette adresse et lui lie ses jetons : une instance
 * d'authentification est donc créée par adresse (voir auth-instance.ts).
 */
export function createAuth(d1Database: D1Database, env: Record<string, unknown> | undefined, origin: string) {
  const db = new Kysely<any>({
    dialect: new D1Dialect({ database: d1Database })
  });

  return betterAuth({
    appName: 'LightFrame',
    secret: requireAuthSecret(env),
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
          async sendOTP({ user, otp }) {
            await sendOtpEmail({
              to: user.email,
              otp,
              locale: (user as { locale?: unknown }).locale,
              env
            });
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
      // Claude, Claude Code et ChatGPT s'identifient par un document de métadonnées (CIMD).
      cimd({ fetchClientMetadataResource, metadataProfile: 'mcp-2026-07-28' })
    ],
    user: {
      // Langue de l'administration ; changée seulement par l'action du profil, qui la valide.
      additionalFields: {
        locale: { type: 'string', required: false, input: false }
      }
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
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
    disabledPaths: ['/request-password-reset', '/reset-password', '/token'],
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
        if (ctx.path !== '/sign-in/email') return;
        const email: unknown = ctx.body?.email;
        if (typeof email === 'string' && email && (await isLoginLocked(d1Database, email))) {
          throw new APIError('TOO_MANY_REQUESTS', {
            code: LOGIN_LOCKED_CODE,
            message: m.auth_err_login_locked({ minutes: LOCK_MINUTES })
          });
        }
      })
    },
    databaseHooks: {
      user: {
        create: {
          // Instance d'un seul site : seul le compte créé par /setup peut s'inscrire.
          // Les suivants arrivent par invitation (jeton valable pour cette adresse), jamais par inscription libre.
          before: async (user, context) => {
            if (isSingleSiteInstance(env)) {
              const existing = await d1Database.prepare('SELECT 1 FROM user LIMIT 1').first();
              const token = context?.headers?.get(INVITATION_HEADER) ?? '';
              const contentDb = (env?.CONTENT_DB as D1Database | undefined) ?? d1Database;
              const invitation = token ? await findInvitation(contentDb, token) : null;
              const invited = invitation !== null && invitation.email === user.email.toLowerCase();
              if (existing && !invited) {
                throw new APIError('FORBIDDEN', {
                  code: REGISTRATION_CLOSED_CODE,
                  message: m.auth_err_registration_closed()
                });
              }
            }
            return { data: user };
          }
        }
      }
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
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
