/**
 * LIGHTFRAME — Mot de passe oublié : demande du lien, puis choix du nouveau mot de passe.
 * La réponse à une demande est toujours la même, que le compte existe ou non.
 */

import { env } from 'cloudflare:workers';
import { fail, redirect } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import type { Actions, PageServerLoad } from './$types';
import { getAuth } from '#lib/server/auth-instance.js';
import { getServerD1 } from '#lib/db/server.js';
import { isEmailConfigured } from '#lib/server/email.js';
import { isSiteInstance } from '#lib/server/site-loader.js';
import { checkTurnstile } from '#lib/server/turnstile.js';
import { normalizeEmail, resetRequestsExceeded, resetTokenEmail } from '#lib/server/password-reset.js';
import { recordSecurityEvent, requestContext, securityDb } from '#lib/server/security/events.js';
import { m } from '#lib/paraglide/messages.js';

const MIN_PASSWORD = 8;
const MAX_PASSWORD = 128;

export const load: PageServerLoad = async ({ url }) => {
  const db = getServerD1();
  const available = Boolean(getAuth(url.origin) && db && (await isEmailConfigured(env)));
  const token = url.searchParams.get('token') ?? '';
  if (!token || !db) return { available, token: null, accountEmail: null };
  return { available, token, accountEmail: await resetTokenEmail(db, token) };
};

export const actions: Actions = {
  request: async ({ request, url, getClientAddress }) => {
    const auth = getAuth(url.origin);
    const db = getServerD1();
    if (!auth || !db || !(await isEmailConfigured(env))) {
      return fail(503, { email: '', message: m.auth_reset_not_available() });
    }

    const form = await request.formData();
    const raw = String(form.get('email') ?? '');
    const email = normalizeEmail(raw);
    if (!email) return fail(400, { email: raw, message: m.auth_email_invalid() });

    const botCheck = await checkTurnstile({
      env,
      token: String(form.get('cf-turnstile-response') ?? ''),
      remoteIp: getClientAddress()
    });
    if (botCheck === 'rejected' || botCheck === 'unverified') {
      return fail(400, { email: raw, message: m.auth_security_check_failed() });
    }

    if (!(await resetRequestsExceeded(db, email))) {
      try {
        await auth.api.requestPasswordReset({ body: { email, redirectTo: `${url.origin}/reset-password` } });
      } catch (err) {
        // Même réponse que pour une adresse inconnue : une erreur ne doit pas révéler qu'un compte existe.
        console.error('[password-reset] lien non envoyé', err);
      }
    }
    return { sent: true, email };
  },

  reset: async (event) => {
    const { request } = event;
    const auth = getAuth(event.url.origin);
    if (!auth) return fail(503, { message: m.auth_reset_not_available(), invalidToken: false });

    const form = await request.formData();
    const token = String(form.get('token') ?? '');
    const password = String(form.get('password') ?? '');
    const confirm = String(form.get('confirm') ?? '');
    if (!token) return fail(400, { message: '', invalidToken: true });
    if (password.length < MIN_PASSWORD || password.length > MAX_PASSWORD) {
      return fail(400, { message: m.auth_err_password_length({ min: MIN_PASSWORD, max: MAX_PASSWORD }), invalidToken: false });
    }
    if (password !== confirm) {
      return fail(400, { message: m.auth_passwords_mismatch(), invalidToken: false });
    }

    const db = securityDb();
    const accountEmail = db ? await resetTokenEmail(db, token) : null;
    try {
      await auth.api.resetPassword({ body: { newPassword: password, token } });
    } catch (err) {
      if (err instanceof APIError && err.body?.code === 'INVALID_TOKEN') {
        return fail(400, { message: '', invalidToken: true });
      }
      throw err;
    }
    if (db && accountEmail) {
      const account = await db.prepare('SELECT id FROM user WHERE email = ?').bind(accountEmail).first<{ id: string }>();
      await recordSecurityEvent(db, {
        kind: 'password_reset',
        context: requestContext(event),
        userId: account?.id ?? null,
        email: accountEmail
      }).catch((err) => console.error('[security] journal non écrit', err));
    }
    redirect(303, isSiteInstance() ? '/admin/login?reset=1' : '/admin?reset=1');
  }
};
