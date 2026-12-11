/**
 * LIGHTFRAME — Envoi d'emails transactionnels.
 *
 * Trois voies, dans cet ordre :
 *   - un serveur SMTP réglé dans l'administration (Réglages > E-mails) ;
 *   - le compte Resend du propriétaire, connecté par le bouton « Connecter Resend » (domaine vérifié) ;
 *   - Resend par les secrets RESEND_API_KEY et RESEND_FROM.
 * Sans aucune, l'envoi lève une erreur explicite (pas de repli silencieux).
 */

import { getLocale, inSentence, isLocale, type Locale } from '#lib/i18n.js';
import { m } from '#lib/paraglide/messages.js';
import { findingText } from '#lib/security-findings.js';
import type { ScanFinding } from '#lib/types/security.js';
import { env as workerEnv } from 'cloudflare:workers';
import type { D1Like } from '#lib/db/d1-adapter.js';
import { formatReplyToHeader, normalizeReplyTo, readSmtp, sendViaSmtp, type MailReplyTo } from '#lib/server/smtp.js';
import { canSend, readConnection, senderName, sendViaResendConnect } from '#lib/server/resend-connect.js';
import emailLogo from '#lib/assets/email-logo.png?url';

interface SendOtpArgs {
  to: string;
  otp: string;
  locale?: unknown;
  env?: Record<string, unknown>;
}

/** Langue du compte destinataire si on la connaît, sinon celle de la requête en cours. */
function mailLocale(preferred: unknown): Locale {
  return typeof preferred === 'string' && isLocale(preferred) ? preferred : getLocale();
}

function getEnvValue(env: Record<string, unknown> | undefined, key: string): string | undefined {
  const value = env?.[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/** Base et secret de l'instance, sinon null. */
function instanceStore(env?: Record<string, unknown>) {
  // Binding lu directement : ce module ne charge pas le résolveur de données complet.
  const db = (workerEnv.CONTENT_DB || workerEnv.AUTH_DB || null) as D1Like | null;
  const secret = getEnvValue(env, 'BETTER_AUTH_SECRET');
  return db && secret ? { db, secret } : null;
}

interface CloudflareSendEmailBinding {
  send(message: {
    from: string;
    to: string;
    subject: string;
    html?: string;
    text?: string;
    replyTo?: string | { email: string; name: string };
  }): Promise<unknown>;
}

function cloudflareEmailBinding(env?: Record<string, unknown>): CloudflareSendEmailBinding | null {
  const fromParam = env?.EMAIL as Partial<CloudflareSendEmailBinding> | undefined;
  if (fromParam && typeof fromParam.send === 'function') {
    return fromParam as CloudflareSendEmailBinding;
  }
  const fromWorker = (workerEnv as unknown as Record<string, unknown> | undefined)?.EMAIL as Partial<CloudflareSendEmailBinding> | undefined;
  if (fromWorker && typeof fromWorker.send === 'function') {
    return fromWorker as CloudflareSendEmailBinding;
  }
  return null;
}

export function hasCloudflareEmailBinding(env?: Record<string, unknown>): boolean {
  return cloudflareEmailBinding(env) !== null;
}

/** Base et secret de l'instance quand un serveur SMTP y est réglé, sinon null. */
async function smtpRoute(env?: Record<string, unknown>) {
  const store = instanceStore(env);
  return store && (await readSmtp(store.db)) ? store : null;
}

/** Base et secret de l'instance quand son compte Resend est connecté et son domaine vérifié, sinon null. */
async function resendConnectRoute(env?: Record<string, unknown>) {
  const store = instanceStore(env);
  return store && canSend(await readConnection(store.db)) ? store : null;
}

export async function isEmailConfigured(env?: Record<string, unknown>): Promise<boolean> {
  return (
    Boolean(getEnvValue(env, 'RESEND_API_KEY')) ||
    hasCloudflareEmailBinding(env) ||
    (await smtpRoute(env)) !== null ||
    (await resendConnectRoute(env)) !== null
  );
}

export const EMAIL_VERIFICATION_OTP_TTL_SECONDS = 600;

export async function sendEmailVerificationCodeEmail({
  to,
  otp,
  minutes,
  origin,
  locale: preferred,
  env
}: {
  to: string;
  otp: string;
  minutes: number;
  origin?: string;
  locale?: unknown;
  env?: Record<string, unknown>;
}): Promise<void> {
  const locale = mailLocale(preferred);
  const title = m.mail_verify_title({}, { locale });
  const body = m.mail_verify_body({}, { locale });
  const note = m.mail_verify_note({ minutes }, { locale });
  const footer = m.mail_verify_footer({}, { locale });
  await deliver(
    env,
    {
      to,
      subject: m.mail_verify_subject({ otp }, { locale }),
      html: accountEmailHtml({
        locale,
        origin,
        title,
        body,
        code: otp,
        note,
        footer
      }),
      text: `${body}\n\n${otp}\n\n${note}\n\n${footer}`
    },
    'Code de confirmation e-mail'
  );
}

export async function sendOtpEmail({ to, otp, locale: preferred, env }: SendOtpArgs): Promise<void> {
  const locale = mailLocale(preferred);
  await deliver(
    env,
    {
      to,
      subject: m.mail_otp_subject({ otp }, { locale }),
      html: otpEmailHtml(otp, locale),
      text: `${m.mail_otp_code_line({ otp }, { locale })}\n\n${m.mail_otp_expiry({}, { locale })} ${m.mail_otp_footer({}, { locale })}`
    },
    'Email OTP'
  );
}

interface InquiryNotificationArgs {
  to: string;
  siteName: string;
  subjectLabel: string;
  name: string;
  email: string;
  phone: string;
  message: string;
  sourceUrl: string;
  /** Turnstile n'a pas pu confirmer qu'un humain a envoyé la demande. */
  unverified?: boolean;
  /** Langue du propriétaire du site, pas celle du visiteur qui écrit. */
  locale: Locale;
  env?: Record<string, unknown>;
}

/** Destinataire des demandes du site public (secret d'instance `INQUIRY_TO`). */
export function inquiryRecipient(env?: Record<string, unknown>): string | undefined {
  return getEnvValue(env, 'INQUIRY_TO');
}

/**
 * Notifie la galerie d'une nouvelle demande.
 *
 * L'appelant enregistre la demande en base AVANT d'appeler cette fonction :
 * un échec d'envoi ne doit jamais faire perdre un contact.
 */
export async function sendInquiryEmail({
  to,
  siteName,
  subjectLabel,
  name,
  email,
  phone,
  message,
  sourceUrl,
  unverified = false,
  locale,
  env
}: InquiryNotificationArgs): Promise<void> {
  const baseSubject = subjectLabel
    ? m.mail_inq_subject({ label: subjectLabel }, { locale })
    : m.mail_inq_subject_site({ site: siteName }, { locale });
  const subject = unverified ? m.mail_inq_unverified({ subject: baseSubject }, { locale }) : baseSubject;

  await deliver(
    env,
    {
      to,
      replyTo: { email, name },
      subject,
      html: inquiryEmailHtml({ locale, siteName, subjectLabel, name, email, phone, message, sourceUrl }),
      text: [
        subject,
        '',
        `${m.mail_inq_name({}, { locale })} : ${name}`,
        `${m.mail_inq_email({}, { locale })} : ${email}`,
        phone ? `${m.mail_inq_phone({}, { locale })} : ${phone}` : '',
        '',
        message || m.mail_inq_no_message({}, { locale }),
        '',
        sourceUrl ? `${m.mail_inq_page({}, { locale })} : ${sourceUrl}` : ''
      ]
        .filter(Boolean)
        .join('\n')
    },
    'Notification de demande'
  );
}

interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Adresse de réponse (celle du prospect, client ou lecteur). */
  replyTo?: MailReplyTo;
}

/** Envoie un e-mail par le serveur SMTP, sinon Resend connecté, sinon Cloudflare Email (`env.EMAIL`), sinon `RESEND_API_KEY`. */
async function deliver(env: Record<string, unknown> | undefined, message: MailMessage, purpose: string): Promise<void> {
  const smtp = await smtpRoute(env);
  const connected = await resendConnectRoute(env);
  const cfEmail = cloudflareEmailBinding(env);
  const apiKey = getEnvValue(env, 'RESEND_API_KEY');
  const failures: string[] = [];
  if (smtp) {
    try {
      await sendViaSmtp(smtp.db, smtp.secret, message);
      return;
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      failures.push(`SMTP : ${reason}`);
      // Serveur SMTP en panne : Resend ou Cloudflare Email prend le relais s'il est disponible.
      if (connected || cfEmail || apiKey) console.error(`[email] ${purpose} : SMTP en échec, bascule (${reason})`);
    }
  }
  if (connected) {
    try {
      await sendViaResendConnect(connected.db, connected.secret, message, await senderName(connected.db));
      return;
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      failures.push(`Resend connecté : ${reason}`);
      if (cfEmail || apiKey) console.error(`[email] ${purpose} : Resend connecté en échec, bascule (${reason})`);
    }
  }
  if (cfEmail) {
    try {
      const from = getEnvValue(env, 'CLOUDFLARE_EMAIL_FROM') ?? getEnvValue(env, 'RESEND_FROM') ?? 'LightFrame <noreply@lightframe.local>';
      const normalizedReply = normalizeReplyTo(message.replyTo);
      const cfReplyTo = normalizedReply
        ? normalizedReply.name
          ? { email: normalizedReply.email, name: normalizedReply.name }
          : normalizedReply.email
        : undefined;
      await cfEmail.send({
        from,
        to: message.to,
        subject: message.subject,
        html: message.html,
        text: message.text,
        ...(cfReplyTo ? { replyTo: cfReplyTo } : {})
      });
      return;
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      failures.push(`Cloudflare Email : ${reason}`);
      if (apiKey) console.error(`[email] ${purpose} : Cloudflare Email en échec, envoi par la clé Resend (${reason})`);
    }
  }
  if (!apiKey) {
    if (failures.length) throw new Error(`${purpose} : échec de l'envoi (${failures.join(' ; ')})`);
    throw new Error(`${purpose} impossible : ni serveur SMTP, ni Resend connecté, ni Cloudflare Email, ni RESEND_API_KEY sur cette instance.`);
  }
  const from = getEnvValue(env, 'RESEND_FROM') ?? 'LightFrame <onboarding@resend.dev>';
  const { replyTo, ...rest } = message;
  const replyHeader = formatReplyToHeader(replyTo);
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from, ...rest, ...(replyHeader ? { reply_to: replyHeader } : {}) })
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`${purpose} : échec de l'envoi (Resend ${res.status}) ${detail}`);
  }
}

export async function sendPasswordResetEmail({
  to,
  link,
  minutes,
  locale: preferred,
  env
}: {
  to: string;
  link: string;
  minutes: number;
  locale?: unknown;
  env?: Record<string, unknown>;
}): Promise<void> {
  const locale = mailLocale(preferred);
  const footer = m.mail_reset_footer({}, { locale });
  await deliver(
    env,
    {
      to,
      subject: m.mail_reset_subject({}, { locale }),
      html: accountEmailHtml({
        locale,
        title: m.auth_new_password({}, { locale }),
        body: m.mail_reset_body({ minutes }, { locale }),
        action: { label: m.auth_new_password_title({}, { locale }), href: link },
        footer
      }),
      text: `${m.mail_reset_text({ minutes }, { locale })}\n${link}\n\n${footer}`
    },
    'Email de réinitialisation'
  );
}

export async function sendPasswordChangedEmail({
  to,
  locale: preferred,
  env,
  fromProfile = false
}: {
  to: string;
  locale?: unknown;
  env?: Record<string, unknown>;
  /** Changé depuis le profil : l'appareil de la personne reste connecté, seuls les autres sont fermés. */
  fromProfile?: boolean;
}): Promise<void> {
  const locale = mailLocale(preferred);
  const body = fromProfile ? m.mail_changed_profile_body({}, { locale }) : m.mail_changed_body({}, { locale });
  const footer = m.mail_changed_footer({ label: m.auth_forgot_password({}, { locale }) }, { locale });
  await deliver(
    env,
    {
      to,
      subject: m.mail_changed_subject({}, { locale }),
      html: accountEmailHtml({ locale, title: m.mail_changed_title({}, { locale }), body, footer }),
      text: `${body}\n\n${footer}`
    },
    'Email de confirmation du mot de passe'
  );
}

export async function sendInvitationEmail({
  to,
  siteName,
  roleLabel,
  roleDescription,
  link,
  days,
  locale: preferred,
  env
}: {
  to: string;
  siteName: string;
  roleLabel: string;
  /** Ce que le rôle permet, affiché sous son nom. */
  roleDescription?: string;
  link: string;
  days: number;
  locale?: unknown;
  env?: Record<string, unknown>;
}): Promise<void> {
  const locale = mailLocale(preferred);
  const intro = m.mail_invite_intro(
    { site: siteName, role: inSentence(roleLabel, locale) },
    { locale }
  );
  const footer = m.mail_invite_footer({}, { locale });
  const origin = new URL(link).origin;
  const adminAddress = `${new URL(link).host}/admin`;
  await deliver(
    env,
    {
      to,
      subject: m.mail_invite_subject({ site: siteName }, { locale }),
      html: accountEmailHtml({
        locale,
        origin,
        title: m.auth_invite_join_title({ site: siteName }, { locale }),
        body: intro,
        details: [
          { label: m.mail_invite_detail_site({}, { locale }), value: siteName },
          { label: m.mail_invite_detail_role({}, { locale }), value: roleLabel, note: roleDescription },
          { label: m.mail_invite_detail_address({}, { locale }), value: adminAddress }
        ],
        steps: {
          title: m.mail_invite_steps_title({}, { locale }),
          items: [
            m.mail_invite_step_password({}, { locale }),
            m.mail_invite_step_2fa({}, { locale }),
            m.mail_invite_step_admin({ address: adminAddress }, { locale })
          ]
        },
        action: { label: m.mail_invite_action({}, { locale }), href: link },
        note: m.mail_invite_body({ days }, { locale }),
        footer,
        signature: m.mail_sent_by({ site: siteName }, { locale })
      }),
      text: `${intro}\n\n${m.mail_invite_text({ days }, { locale })}\n${link}\n\n${footer}`
    },
    'Email d’invitation'
  );
}

/** Date lisible dans la langue du destinataire (fuseau de Paris, comme le reste des e-mails). */
function mailDate(iso: string, locale: Locale): string {
  return new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' });
}

interface TransferMailBase {
  to: string;
  siteName: string;
  /** Adresse de l'instance (`https://exemple.fr`), pour le logo. */
  origin: string;
  locale?: unknown;
  env?: Record<string, unknown>;
}

/** Code à 6 chiffres d'une étape du transfert du rôle de super administrateur. */
export async function sendSuperAdminCodeEmail({
  to,
  siteName,
  origin,
  code,
  minutes,
  successorEmail,
  locale: preferred,
  env
}: TransferMailBase & { code: string; minutes: number; /** Absent : le code va au remplaçant. */ successorEmail?: string }): Promise<void> {
  const locale = mailLocale(preferred);
  const body = successorEmail
    ? m.mail_sa_code_owner({ site: siteName, email: successorEmail }, { locale })
    : m.mail_sa_code_successor({ site: siteName }, { locale });
  const note = m.mail_sa_code_note({ minutes }, { locale });
  const footer = m.mail_sa_footer({}, { locale });
  await deliver(
    env,
    {
      to,
      subject: m.mail_sa_code_subject({ code }, { locale }),
      html: accountEmailHtml({
        locale,
        origin,
        title: m.mail_sa_code_title({}, { locale }),
        body,
        code,
        note,
        footer,
        signature: m.mail_sent_by({ site: siteName }, { locale })
      }),
      text: `${body}\n\n${code}\n\n${note}\n\n${footer}`
    },
    'Code de transfert'
  );
}

/** Le remplaçant désigné : ce que le rôle permet, les étapes, le lien. */
export async function sendSuperAdminDesignationEmail({
  to,
  siteName,
  origin,
  link,
  expiresAt,
  roleLabel,
  roleDescription,
  locale: preferred,
  env
}: TransferMailBase & { link: string; expiresAt: string; roleLabel: string; roleDescription: string }): Promise<void> {
  const locale = mailLocale(preferred);
  const intro = m.mail_sa_designate_intro({ site: siteName }, { locale });
  const note = m.mail_sa_designate_note({ date: mailDate(expiresAt, locale) }, { locale });
  const footer = m.mail_sa_footer({}, { locale });
  const adminAddress = `${new URL(origin).host}/admin`;
  await deliver(
    env,
    {
      to,
      subject: m.mail_sa_designate_subject({ site: siteName }, { locale }),
      html: accountEmailHtml({
        locale,
        origin,
        title: m.sa_page_title({ site: siteName }, { locale }),
        body: intro,
        details: [
          { label: m.mail_invite_detail_site({}, { locale }), value: siteName },
          { label: m.mail_invite_detail_role({}, { locale }), value: roleLabel, note: roleDescription },
          { label: m.mail_invite_detail_address({}, { locale }), value: adminAddress }
        ],
        steps: {
          title: m.mail_invite_steps_title({}, { locale }),
          items: [
            m.mail_sa_step_account({}, { locale }),
            m.mail_invite_step_2fa({}, { locale }),
            m.mail_sa_step_confirm({}, { locale })
          ]
        },
        action: { label: m.mail_sa_action({}, { locale }), href: link },
        note,
        footer,
        signature: m.mail_sent_by({ site: siteName }, { locale })
      }),
      text: `${intro}\n\n${note}\n${link}\n\n${footer}`
    },
    'Désignation du propriétaire'
  );
}

/**
 * Transfert demandé : au super administrateur en place (avec le lien d'annulation) ou aux autres
 * administrateurs (sans lien), pour qu'une demande faite à leur insu se voie tout de suite.
 */
export async function sendSuperAdminStartedEmail({
  to,
  siteName,
  origin,
  successorEmail,
  ip,
  cancelLink,
  locale: preferred,
  env
}: TransferMailBase & { successorEmail: string; ip: string | null; /** Absent : e-mail aux administrateurs. */ cancelLink?: string }): Promise<void> {
  const locale = mailLocale(preferred);
  const body = cancelLink
    ? m.mail_sa_started_owner({ site: siteName, email: successorEmail }, { locale })
    : m.mail_sa_started_admins({ site: siteName, email: successorEmail }, { locale });
  const footer = m.mail_sa_footer({}, { locale });
  const details = [
    { label: m.mail_invite_detail_site({}, { locale }), value: siteName },
    { label: m.mail_sa_detail_successor({}, { locale }), value: successorEmail },
    ...(ip ? [{ label: m.mail_sa_detail_ip({}, { locale }), value: ip }] : [])
  ];
  const note = cancelLink ? m.mail_sa_started_note({}, { locale }) : undefined;
  await deliver(
    env,
    {
      to,
      subject: m.mail_sa_started_subject({ site: siteName }, { locale }),
      html: accountEmailHtml({
        locale,
        origin,
        title: m.mail_sa_started_title({}, { locale }),
        body,
        details,
        action: cancelLink ? { label: m.sa_cancel({}, { locale }), href: cancelLink } : undefined,
        note,
        footer,
        signature: m.mail_sent_by({ site: siteName }, { locale })
      }),
      text: `${body}${note ? `\n\n${note}` : ''}${cancelLink ? `\n${cancelLink}` : ''}\n\n${footer}`
    },
    'Alerte de transfert'
  );
}

/** Transfert terminé : au nouveau et à l'ancien super administrateur. */
export async function sendSuperAdminDoneEmail({
  to,
  siteName,
  origin,
  successorEmail,
  previous,
  locale: preferred,
  env
}: TransferMailBase & { successorEmail: string; /** Pour l'ancien titulaire : garde-t-il un accès d'administrateur ? */ previous?: 'kept' | 'removed' }): Promise<void> {
  const locale = mailLocale(preferred);
  const lines = [m.mail_sa_done_body({ site: siteName, email: successorEmail }, { locale })];
  if (previous === 'kept') lines.push(m.mail_sa_done_kept({}, { locale }));
  if (previous === 'removed') lines.push(m.mail_sa_done_removed({}, { locale }));
  const body = lines.join(' ');
  const footer = m.mail_sa_footer({}, { locale });
  await deliver(
    env,
    {
      to,
      subject: m.mail_sa_done_subject({ site: siteName }, { locale }),
      html: accountEmailHtml({
        locale,
        origin,
        title: m.mail_sa_done_title({}, { locale }),
        body,
        action: { label: m.sa_page_open({}, { locale }), href: `${origin}/admin` },
        footer,
        signature: m.mail_sent_by({ site: siteName }, { locale })
      }),
      text: `${body}\n${origin}/admin\n\n${footer}`
    },
    'Fin de transfert'
  );
}

export async function sendSecurityAlertEmail({
  to,
  locale: preferred,
  siteName,
  findings: scanFindings,
  env
}: {
  to: string;
  locale?: unknown;
  siteName: string;
  findings: ScanFinding[];
  env?: Record<string, unknown>;
}): Promise<void> {
  const locale = mailLocale(preferred);
  const findings = scanFindings.map((finding) => findingText(finding, locale));
  const subject = m.mail_sec_subject({ count: findings.length, site: siteName }, { locale });
  const footer = m.mail_sec_footer({}, { locale });
  const items = findings
    .map(
      (finding) =>
        `<li style="margin:0 0 14px;"><strong style="color:#0f172a;">${escapeHtml(finding.title)}</strong><br>${escapeHtml(finding.detail)}</li>`
    )
    .join('');
  await deliver(
    env,
    {
      to,
      subject,
      html: `<!doctype html>
<html lang="${locale}">
  <body style="margin:0;background:#0a0a0a;font-family:ui-sans-serif,system-ui,-apple-system,sans-serif;">
    <div style="max-width:560px;margin:0 auto;padding:40px 24px;">
      <div style="background:#ffffff;border-radius:16px;padding:36px 32px;box-shadow:0 24px 70px rgba(0,0,0,0.35);">
        <p style="margin:0 0 8px;font-size:13px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#6366f1;">${escapeHtml(siteName)}</p>
        <h1 style="margin:0 0 16px;font-size:22px;font-weight:800;letter-spacing:-0.02em;color:#0f172a;">${escapeHtml(m.mail_sec_title({}, { locale }))}</h1>
        <ul style="margin:0 0 24px;padding-left:18px;font-size:14px;line-height:1.6;color:#64748b;">${items}</ul>
        <p style="margin:0;font-size:13px;line-height:1.6;color:#94a3b8;">${escapeHtml(footer)}</p>
      </div>
    </div>
  </body>
</html>`,
      text: [
        subject,
        '',
        ...findings.map((finding) => `- ${finding.title}\n  ${finding.detail}`),
        '',
        footer
      ].join('\n')
    },
    'Alerte de sécurité'
  );
}

export async function sendBackupFailedEmail({
  to,
  locale: preferred,
  siteName,
  target,
  reason,
  env
}: {
  to: string;
  locale?: unknown;
  siteName: string;
  target: 'r2' | 's3';
  reason: string;
  env?: Record<string, unknown>;
}): Promise<void> {
  const locale = mailLocale(preferred);
  const subject = m.mail_backup_subject({ site: siteName }, { locale });
  const body = target === 's3' ? m.mail_backup_body_s3({}, { locale }) : m.mail_backup_body_r2({}, { locale });
  const footer = m.mail_backup_footer({}, { locale });
  await deliver(
    env,
    {
      to,
      subject,
      html: `<!doctype html>
<html lang="${locale}">
  <body style="margin:0;background:#0a0a0a;font-family:ui-sans-serif,system-ui,-apple-system,sans-serif;">
    <div style="max-width:560px;margin:0 auto;padding:40px 24px;">
      <div style="background:#ffffff;border-radius:16px;padding:36px 32px;box-shadow:0 24px 70px rgba(0,0,0,0.35);">
        <p style="margin:0 0 8px;font-size:13px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#6366f1;">${escapeHtml(siteName)}</p>
        <h1 style="margin:0 0 16px;font-size:22px;font-weight:800;letter-spacing:-0.02em;color:#0f172a;">${escapeHtml(m.mail_backup_title({}, { locale }))}</h1>
        <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#64748b;">${escapeHtml(body)}</p>
        <p style="margin:0 0 24px;padding:12px 14px;border-radius:10px;background:#f1f5f9;font-size:13px;line-height:1.6;color:#0f172a;">${escapeHtml(reason)}</p>
        <p style="margin:0;font-size:13px;line-height:1.6;color:#94a3b8;">${escapeHtml(footer)}</p>
      </div>
    </div>
  </body>
</html>`,
      text: [subject, '', body, '', reason, '', footer].join('\n')
    },
    'Échec de sauvegarde'
  );
}

/**
 * Prévient le propriétaire d'un commentaire en attente de validation. Le commentaire est déjà en
 * base : un échec d'envoi n'empêche pas de le modérer dans l'administration.
 */
export async function sendCommentEmail({
  to,
  locale: preferred,
  siteName,
  postTitle,
  authorName,
  authorEmail,
  content,
  moderationUrl,
  unverified = false,
  env
}: {
  to: string;
  locale?: unknown;
  siteName: string;
  postTitle: string;
  authorName: string;
  authorEmail?: string;
  content: string;
  moderationUrl: string;
  unverified?: boolean;
  env?: Record<string, unknown>;
}): Promise<void> {
  const locale = mailLocale(preferred);
  const baseSubject = m.mail_comment_subject({ post: postTitle }, { locale });
  const subject = unverified ? m.mail_inq_unverified({ subject: baseSubject }, { locale }) : baseSubject;
  const intro = m.mail_comment_body({ name: authorName }, { locale });
  const action = m.mail_comment_action({}, { locale });
  const excerpt = content.length > 1200 ? `${content.slice(0, 1200)}…` : content;
  await deliver(
    env,
    {
      to,
      ...(authorEmail ? { replyTo: { email: authorEmail, name: authorName } } : {}),
      subject,
      html: `<!doctype html>
<html lang="${locale}">
  <body style="margin:0;background:#0a0a0a;font-family:ui-sans-serif,system-ui,-apple-system,sans-serif;">
    <div style="max-width:560px;margin:0 auto;padding:40px 24px;">
      <div style="background:#ffffff;border-radius:16px;padding:36px 32px;box-shadow:0 24px 70px rgba(0,0,0,0.35);">
        <p style="margin:0 0 8px;font-size:13px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#6366f1;">${escapeHtml(siteName)}</p>
        <h1 style="margin:0 0 16px;font-size:22px;font-weight:800;letter-spacing:-0.02em;color:#0f172a;">${escapeHtml(postTitle)}</h1>
        <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#64748b;">${escapeHtml(intro)}</p>
        <p style="margin:0 0 24px;padding:12px 14px;border-radius:10px;background:#f1f5f9;font-size:14px;line-height:1.6;color:#0f172a;white-space:pre-wrap;">${escapeHtml(excerpt)}</p>
        <a href="${escapeHtml(moderationUrl)}" style="display:inline-block;padding:12px 20px;border-radius:10px;background:#0f172a;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;">${escapeHtml(action)}</a>
      </div>
    </div>
  </body>
</html>`,
      text: [subject, '', intro, '', excerpt, '', `${action} : ${moderationUrl}`].join('\n')
    },
    'Notification de commentaire'
  );
}

/**
 * Prévient un membre du site d'une mention `@` ou d'une nouvelle remarque sur une page
 * (commentaires éditoriaux et retours de relecteurs sur lien d'aperçu).
 */
export async function sendPageCommentEmail({
  to,
  locale: preferred,
  siteName,
  pageTitle,
  authorName,
  body,
  threadUrl,
  kind,
  env
}: {
  to: string;
  locale?: unknown;
  siteName: string;
  pageTitle: string;
  authorName: string;
  body: string;
  threadUrl: string;
  kind: 'mention' | 'reply' | 'review';
  env?: Record<string, unknown>;
}): Promise<void> {
  const locale = mailLocale(preferred);
  const subject =
    kind === 'mention'
      ? m.mail_page_comment_mention_subject({ name: authorName, page: pageTitle }, { locale })
      : kind === 'reply'
        ? m.mail_page_comment_reply_subject({ name: authorName, page: pageTitle }, { locale })
        : m.mail_page_comment_review_subject({ name: authorName, page: pageTitle }, { locale });
  const intro =
    kind === 'mention'
      ? m.mail_page_comment_mention_intro({ name: authorName, page: pageTitle }, { locale })
      : kind === 'reply'
        ? m.mail_page_comment_reply_intro({ name: authorName, page: pageTitle }, { locale })
        : m.mail_page_comment_review_intro({ name: authorName, page: pageTitle }, { locale });
  const action = m.mail_page_comment_action({}, { locale });
  const excerpt = body.length > 1200 ? `${body.slice(0, 1200)}…` : body;
  await deliver(
    env,
    {
      to,
      subject,
      html: `<!doctype html>
<html lang="${locale}">
  <body style="margin:0;background:#0a0a0a;font-family:ui-sans-serif,system-ui,-apple-system,sans-serif;">
    <div style="max-width:560px;margin:0 auto;padding:40px 24px;">
      <div style="background:#ffffff;border-radius:16px;padding:36px 32px;box-shadow:0 24px 70px rgba(0,0,0,0.35);">
        <p style="margin:0 0 8px;font-size:13px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#6366f1;">${escapeHtml(siteName)}</p>
        <h1 style="margin:0 0 16px;font-size:22px;font-weight:800;letter-spacing:-0.02em;color:#0f172a;">${escapeHtml(pageTitle)}</h1>
        <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#64748b;">${escapeHtml(intro)}</p>
        <p style="margin:0 0 24px;padding:12px 14px;border-radius:10px;background:#f1f5f9;font-size:14px;line-height:1.6;color:#0f172a;white-space:pre-wrap;">${escapeHtml(excerpt)}</p>
        <a href="${escapeHtml(threadUrl)}" style="display:inline-block;padding:12px 20px;border-radius:10px;background:#0f172a;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;">${escapeHtml(action)}</a>
      </div>
    </div>
  </body>
</html>`,
      text: [subject, '', intro, '', excerpt, '', `${action} : ${threadUrl}`].join('\n')
    },
    'Notification de commentaire éditorial'
  );
}

/** E-mail de test envoyé depuis Réglages > E-mails, par la voie configurée. */
export async function sendTestEmail({ to, locale: preferred, env }: { to: string; locale?: unknown; env?: Record<string, unknown> }): Promise<void> {
  const locale = mailLocale(preferred);
  const subject = m.mail_test_subject({}, { locale });
  const body = m.mail_test_body({}, { locale });
  await deliver(
    env,
    {
      to,
      subject,
      html: accountEmailHtml({ locale, title: subject, body, footer: m.mail_test_footer({}, { locale }) }),
      text: [subject, '', body].join('\n')
    },
    'E-mail de test'
  );
}

export interface OrderMailLine {
  title: string;
  qty: number;
  amount: string;
}

export interface OrderMailTotals {
  total: string;
  /** Frais de livraison mis en forme ; vide sans livraison. */
  shipping: string;
  vat: string;
}

/** Lignes texte d'une commande : produits, livraison, total, TVA comprise. */
function orderTextLines(locale: Locale, lines: OrderMailLine[], totals: OrderMailTotals): string[] {
  return [
    ...lines.map((line) => `${line.title} × ${line.qty} — ${line.amount}`),
    ...(totals.shipping ? [`${m.shop_shipping_line({}, { locale })} — ${totals.shipping}`] : []),
    `${m.shop_total({}, { locale })} — ${totals.total}`,
    m.shop_vat_included({ amount: totals.vat }, { locale })
  ];
}

function orderEmailHtml(args: { locale: Locale; siteName: string; title: string; intro: string; lines: OrderMailLine[]; totals: OrderMailTotals; links: Array<{ label: string; href: string }>; footer: string }): string {
  const shippingRow = args.totals.shipping
    ? `<tr><td style="padding:6px 0;color:#0f172a;">${escapeHtml(m.shop_shipping_line({}, { locale: args.locale }))}</td><td style="padding:6px 0;text-align:right;color:#0f172a;">${escapeHtml(args.totals.shipping)}</td></tr>`
    : '';
  const rows = args.lines
    .map((line) => `<tr><td style="padding:6px 0;color:#0f172a;">${escapeHtml(line.title)} × ${line.qty}</td><td style="padding:6px 0;text-align:right;color:#0f172a;">${escapeHtml(line.amount)}</td></tr>`)
    .join('');
  const links = args.links
    .map((link) => `<p style="margin:0 0 10px;"><a href="${escapeHtml(link.href)}" style="display:inline-block;padding:10px 16px;border-radius:10px;background:#0f172a;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;">${escapeHtml(link.label)}</a></p>`)
    .join('');
  return `<!doctype html>
<html lang="${args.locale}">
  <body style="margin:0;background:#f1f5f9;font-family:ui-sans-serif,system-ui,-apple-system,sans-serif;">
    <div style="max-width:560px;margin:0 auto;padding:40px 24px;">
      <div style="background:#ffffff;border-radius:16px;padding:36px 32px;">
        <p style="margin:0 0 8px;font-size:13px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#6366f1;">${escapeHtml(args.siteName)}</p>
        <h1 style="margin:0 0 16px;font-size:22px;font-weight:800;color:#0f172a;">${escapeHtml(args.title)}</h1>
        <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#64748b;">${escapeHtml(args.intro)}</p>
        <table style="width:100%;border-collapse:collapse;font-size:14px;margin:0 0 8px;">${rows}${shippingRow}<tr><td style="padding:10px 0 0;border-top:1px solid #e2e8f0;font-weight:700;">${escapeHtml(m.shop_total({}, { locale: args.locale }))}</td><td style="padding:10px 0 0;border-top:1px solid #e2e8f0;text-align:right;font-weight:700;">${escapeHtml(args.totals.total)}</td></tr></table>
        <p style="margin:0;font-size:12px;color:#94a3b8;">${escapeHtml(m.shop_vat_included({ amount: args.totals.vat }, { locale: args.locale }))}</p>
        <div style="margin:24px 0 0;">${links}</div>
        <p style="margin:16px 0 0;font-size:13px;line-height:1.6;color:#94a3b8;">${escapeHtml(args.footer)}</p>
      </div>
    </div>
  </body>
</html>`;
}

/** Confirmation au client : récapitulatif, page de la commande, liens de téléchargement. */
export async function sendOrderConfirmation(args: {
  to: string;
  locale?: unknown;
  siteName: string;
  number: number;
  lines: OrderMailLine[];
  totals: OrderMailTotals;
  orderUrl: string;
  downloads: Array<{ title: string; href: string }>;
  env?: Record<string, unknown>;
}): Promise<void> {
  const locale = mailLocale(args.locale);
  const subject = m.mail_order_subject({ number: args.number, site: args.siteName }, { locale });
  const intro = args.downloads.length > 0 ? m.mail_order_intro_downloads({}, { locale }) : m.mail_order_intro({}, { locale });
  const links = [
    ...args.downloads.map((download) => ({ label: m.mail_order_download({ title: download.title }, { locale }), href: download.href })),
    { label: m.mail_order_view({}, { locale }), href: args.orderUrl }
  ];
  await deliver(
    args.env,
    {
      to: args.to,
      subject,
      html: orderEmailHtml({ locale, siteName: args.siteName, title: subject, intro, lines: args.lines, totals: args.totals, links, footer: m.mail_order_footer({}, { locale }) }),
      text: [subject, '', intro, '', ...orderTextLines(locale, args.lines, args.totals), '', ...links.map((link) => `${link.label}: ${link.href}`)].join('\n')
    },
    'Confirmation de commande'
  );
}

/** Nouvelle commande payée, pour le marchand. */
export async function sendNewOrderEmail(args: {
  to: string;
  locale?: unknown;
  siteName: string;
  number: number;
  customer: string;
  customerEmail?: string;
  lines: OrderMailLine[];
  totals: OrderMailTotals;
  adminUrl: string;
  env?: Record<string, unknown>;
}): Promise<void> {
  const locale = mailLocale(args.locale);
  const subject = m.mail_neworder_subject({ number: args.number, total: args.totals.total }, { locale });
  const intro = m.mail_neworder_intro({ customer: args.customer }, { locale });
  await deliver(
    args.env,
    {
      to: args.to,
      ...(args.customerEmail ? { replyTo: { email: args.customerEmail, name: args.customer } } : {}),
      subject,
      html: orderEmailHtml({ locale, siteName: args.siteName, title: subject, intro, lines: args.lines, totals: args.totals, links: [{ label: m.mail_neworder_action({}, { locale }), href: args.adminUrl }], footer: '' }),
      text: [subject, '', intro, '', ...orderTextLines(locale, args.lines, args.totals), '', args.adminUrl].join('\n')
    },
    'Notification de commande'
  );
}

/** Couleurs et police des e-mails de compte, reprises de l'écran de connexion de l'administration. */
const MAIL = {
  page: '#f2f3f5',
  card: '#ffffff',
  ink: '#141416',
  text: '#4b5058',
  muted: '#646973',
  line: '#e7e8eb',
  panel: '#f7f7f8',
  font: "-apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
};

/**
 * Gabarit des e-mails de compte (invitation, mot de passe) : carte blanche centrée sur fond clair,
 * logo, titre, bouton noir pleine largeur. Mise en page en tableaux, la seule que Gmail et Outlook
 * respectent. Le logo est servi par l'instance elle-même quand son adresse est connue.
 */
function accountEmailHtml(args: {
  locale: Locale;
  title: string;
  body: string;
  action?: { label: string; href: string };
  footer: string;
  /** Adresse de l'instance (`https://exemple.fr`) : affiche le logo servi par elle. */
  origin?: string;
  details?: Array<{ label: string; value: string; note?: string }>;
  steps?: { title: string; items: string[] };
  /** Précision sous le bouton (validité d'un lien), ou sous le code. */
  note?: string;
  signature?: string;
  /** Code à usage unique, affiché en grand. */
  code?: string;
}): string {
  const logo = args.origin
    ? `<img src="${escapeHtml(args.origin + emailLogo)}" width="169" height="32" alt="Lightframe" style="display:block;margin:0 auto;border:0;height:32px;width:169px;">`
    : `<span style="font-size:24px;font-weight:700;letter-spacing:-0.02em;color:${MAIL.ink};">Lightframe</span>`;
  const details = args.details?.length
    ? `<tr><td style="padding:0 0 28px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${MAIL.panel};border-radius:16px;">
            ${args.details
              .map(
                (detail, index) => `<tr><td style="padding:${index === 0 ? '18px' : '0'} 20px 18px;">
              <p style="margin:0 0 4px;font-size:12px;font-weight:600;letter-spacing:0.02em;color:${MAIL.muted};">${escapeHtml(detail.label)}</p>
              <p style="margin:0;font-size:15px;font-weight:600;color:${MAIL.ink};">${escapeHtml(detail.value)}</p>${
                detail.note ? `\n              <p style="margin:4px 0 0;font-size:13px;line-height:1.5;color:${MAIL.text};">${escapeHtml(detail.note)}</p>` : ''
              }
            </td></tr>`
              )
              .join('\n            ')}
          </table>
        </td></tr>`
    : '';
  const steps = args.steps
    ? `<tr><td style="padding:0 0 28px;">
          <p style="margin:0 0 14px;font-size:15px;font-weight:600;color:${MAIL.ink};">${escapeHtml(args.steps.title)}</p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            ${args.steps.items
              .map(
                (item, index) => `<tr>
              <td width="28" valign="top" style="padding:0 0 12px;"><span style="display:inline-block;width:22px;height:22px;border-radius:11px;background:${MAIL.ink};color:#ffffff;font-size:12px;font-weight:700;line-height:22px;text-align:center;">${index + 1}</span></td>
              <td valign="top" style="padding:1px 0 12px 8px;font-size:14px;line-height:1.55;color:${MAIL.text};">${escapeHtml(item)}</td>
            </tr>`
              )
              .join('\n            ')}
          </table>
        </td></tr>`
    : '';
  const action = args.action
    ? `<tr><td style="padding:0 0 16px;">
          <a href="${escapeHtml(args.action.href)}" style="display:block;background:${MAIL.ink};color:#ffffff;font-size:16px;font-weight:600;text-align:center;text-decoration:none;border-radius:14px;padding:16px 24px;">${escapeHtml(args.action.label)}</a>
        </td></tr>
        <tr><td style="padding:0 0 24px;text-align:center;">${
          args.note ? `<p style="margin:0 0 6px;font-size:13px;line-height:1.5;color:${MAIL.text};">${escapeHtml(args.note)}</p>` : ''
        }
          <p style="margin:0;font-size:12px;line-height:1.5;color:${MAIL.muted};word-break:break-all;">${escapeHtml(args.action.href)}</p>
        </td></tr>`
    : args.note
      ? `<tr><td style="padding:0 0 24px;text-align:center;"><p style="margin:0;font-size:13px;line-height:1.5;color:${MAIL.text};">${escapeHtml(args.note)}</p></td></tr>`
      : '';
  const code = args.code
    ? `<tr><td align="center" style="padding:0 0 20px;">
          <p style="margin:0;padding:18px 24px;background:${MAIL.panel};border-radius:16px;font-size:34px;font-weight:700;letter-spacing:0.3em;color:${MAIL.ink};font-variant-numeric:tabular-nums;">${escapeHtml(args.code)}</p>
        </td></tr>`
    : '';
  return `<!doctype html>
<html lang="${args.locale}">
  <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(args.title)}</title></head>
  <body style="margin:0;padding:0;background:${MAIL.page};font-family:${MAIL.font};-webkit-font-smoothing:antialiased;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${MAIL.page};">
      <tr><td align="center" style="padding:48px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:${MAIL.card};border-radius:28px;box-shadow:0 24px 60px rgba(20,20,22,0.08);">
          <tr><td style="padding:44px 36px 36px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
              <tr><td align="center" style="padding:0 0 32px;">${logo}</td></tr>
              <tr><td align="center" style="padding:0 0 10px;"><h1 style="margin:0;font-size:26px;font-weight:700;letter-spacing:-0.02em;line-height:1.2;color:${MAIL.ink};">${escapeHtml(args.title)}</h1></td></tr>
              <tr><td align="center" style="padding:0 0 28px;"><p style="margin:0;font-size:16px;line-height:1.55;color:${MAIL.text};">${escapeHtml(args.body)}</p></td></tr>
              ${code}
              ${details}
              ${steps}
              ${action}
              <tr><td style="padding:20px 0 0;border-top:1px solid ${MAIL.line};text-align:center;"><p style="margin:0;font-size:12px;line-height:1.6;color:${MAIL.muted};">${escapeHtml(args.footer)}</p></td></tr>
            </table>
          </td></tr>
        </table>${
          args.signature ? `\n        <p style="margin:20px 0 0;font-size:12px;color:${MAIL.muted};text-align:center;">${escapeHtml(args.signature)}</p>` : ''
        }
      </td></tr>
    </table>
  </body>
</html>`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function inquiryEmailHtml(args: {
  locale: Locale;
  siteName: string;
  subjectLabel: string;
  name: string;
  email: string;
  phone: string;
  message: string;
  sourceUrl: string;
}): string {
  const rows: Array<[string, string]> = [
    [m.mail_inq_name({}, { locale: args.locale }), args.name],
    [m.mail_inq_email({}, { locale: args.locale }), args.email],
    [m.mail_inq_phone({}, { locale: args.locale }), args.phone],
    [m.mail_inq_page({}, { locale: args.locale }), args.sourceUrl]
  ].filter(([, v]) => Boolean(v)) as Array<[string, string]>;

  const rowsHtml = rows
    .map(
      ([label, value]) =>
        `<tr><td style="padding:6px 16px 6px 0;font-size:13px;color:#94a3b8;white-space:nowrap;">${label}</td><td style="padding:6px 0;font-size:14px;color:#0f172a;">${escapeHtml(value)}</td></tr>`
    )
    .join('');

  return `<!doctype html>
<html lang="${args.locale}">
  <body style="margin:0;background:#0a0a0a;font-family:ui-sans-serif,system-ui,-apple-system,sans-serif;">
    <div style="max-width:560px;margin:0 auto;padding:40px 24px;">
      <div style="background:#ffffff;border-radius:16px;padding:36px 32px;box-shadow:0 24px 70px rgba(0,0,0,0.35);">
        <p style="margin:0 0 8px;font-size:13px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#6366f1;">${escapeHtml(args.siteName)}</p>
        <h1 style="margin:0 0 4px;font-size:22px;font-weight:800;letter-spacing:-0.02em;color:#0f172a;">${escapeHtml(m.mail_inq_title({}, { locale: args.locale }))}</h1>
        ${args.subjectLabel ? `<p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#64748b;">${escapeHtml(args.subjectLabel)}</p>` : '<div style="height:16px"></div>'}
        <table style="width:100%;border-collapse:collapse;margin-bottom:24px;">${rowsHtml}</table>
        ${
          args.message
            ? `<div style="background:#f1f5f9;border-radius:12px;padding:18px 20px;font-size:14px;line-height:1.7;color:#0f172a;white-space:pre-wrap;">${escapeHtml(args.message)}</div>`
            : ''
        }
        <p style="margin:24px 0 0;font-size:13px;line-height:1.6;color:#94a3b8;">${escapeHtml(m.mail_inq_reply({}, { locale: args.locale }))}</p>
      </div>
    </div>
  </body>
</html>`;
}

function otpEmailHtml(otp: string, locale: Locale): string {
  return `<!doctype html>
<html lang="${locale}">
  <body style="margin:0;background:#0a0a0a;font-family:ui-sans-serif,system-ui,-apple-system,sans-serif;">
    <div style="max-width:440px;margin:0 auto;padding:40px 24px;">
      <div style="background:#ffffff;border-radius:16px;padding:36px 32px;box-shadow:0 24px 70px rgba(0,0,0,0.35);">
        <p style="margin:0 0 8px;font-size:13px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#6366f1;">LightFrame</p>
        <h1 style="margin:0 0 8px;font-size:22px;font-weight:800;letter-spacing:-0.02em;color:#0f172a;">${escapeHtml(m.mail_otp_title({}, { locale }))}</h1>
        <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#64748b;">${escapeHtml(`${m.mail_otp_body({}, { locale })} ${m.mail_otp_expiry({}, { locale })}`)}</p>
        <div style="font-size:34px;font-weight:800;letter-spacing:0.3em;color:#0f172a;background:#f1f5f9;border-radius:12px;padding:18px 0;text-align:center;">${otp}</div>
        <p style="margin:24px 0 0;font-size:13px;line-height:1.6;color:#94a3b8;">${escapeHtml(m.mail_otp_footer({}, { locale }))}</p>
      </div>
    </div>
  </body>
</html>`;
}
