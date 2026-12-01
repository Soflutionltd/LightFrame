/**
 * LIGHTFRAME — Envoi d'emails transactionnels.
 *
 * Deux voies, au choix de l'instance :
 *   - un serveur SMTP réglé dans l'administration (Réglages > E-mails), prioritaire s'il existe ;
 *   - Resend (API REST) par les secrets RESEND_API_KEY et RESEND_FROM.
 * Sans l'un ni l'autre, l'envoi lève une erreur explicite (pas de repli silencieux).
 */

import { getLocale, inSentence, isLocale, type Locale } from '#lib/i18n.js';
import { m } from '#lib/paraglide/messages.js';
import { findingText } from '#lib/security-findings.js';
import type { ScanFinding } from '#lib/types/security.js';
import { env as workerEnv } from 'cloudflare:workers';
import type { D1Like } from '#lib/db/d1-adapter.js';
import { readSmtp, sendViaSmtp } from '#lib/server/smtp.js';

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

/** Base et secret de l'instance quand un serveur SMTP y est réglé, sinon null. */
async function smtpRoute(env?: Record<string, unknown>) {
  // Binding lu directement : ce module ne charge pas le résolveur de données complet.
  const db = (workerEnv.CONTENT_DB || workerEnv.AUTH_DB || null) as D1Like | null;
  const secret = getEnvValue(env, 'BETTER_AUTH_SECRET');
  if (!db || !secret || !(await readSmtp(db))) return null;
  return { db, secret };
}

export async function isEmailConfigured(env?: Record<string, unknown>): Promise<boolean> {
  return Boolean(getEnvValue(env, 'RESEND_API_KEY')) || (await smtpRoute(env)) !== null;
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
      replyTo: email,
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
  /** Adresse de réponse (celle du visiteur, pour une demande). */
  replyTo?: string;
}

/** Envoie un e-mail par le serveur SMTP de l'instance s'il est réglé, sinon par Resend. */
async function deliver(env: Record<string, unknown> | undefined, message: MailMessage, purpose: string): Promise<void> {
  const smtp = await smtpRoute(env);
  const apiKey = getEnvValue(env, 'RESEND_API_KEY');
  if (smtp) {
    try {
      await sendViaSmtp(smtp.db, smtp.secret, message);
      return;
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      // Serveur SMTP en panne : Resend prend le relais s'il est configuré (codes de connexion compris).
      if (!apiKey) throw new Error(`${purpose} : échec de l'envoi par SMTP (${reason})`);
      console.error(`[email] ${purpose} : SMTP en échec, envoi par Resend (${reason})`);
    }
  }
  if (!apiKey) {
    throw new Error(`${purpose} impossible : ni serveur SMTP ni RESEND_API_KEY configurés sur cette instance.`);
  }
  const from = getEnvValue(env, 'RESEND_FROM') ?? 'LightFrame <onboarding@resend.dev>';
  const { replyTo, ...rest } = message;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from, ...rest, ...(replyTo ? { reply_to: replyTo } : {}) })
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
  env
}: {
  to: string;
  locale?: unknown;
  env?: Record<string, unknown>;
}): Promise<void> {
  const locale = mailLocale(preferred);
  const body = m.mail_changed_body({}, { locale });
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
  inviterName,
  roleLabel,
  link,
  days,
  locale: preferred,
  env
}: {
  to: string;
  siteName: string;
  inviterName: string;
  roleLabel: string;
  link: string;
  days: number;
  locale?: unknown;
  env?: Record<string, unknown>;
}): Promise<void> {
  const locale = mailLocale(preferred);
  const intro = m.mail_invite_intro(
    { inviter: inviterName, site: siteName, role: inSentence(roleLabel, locale) },
    { locale }
  );
  const footer = m.mail_invite_footer({}, { locale });
  await deliver(
    env,
    {
      to,
      subject: m.mail_invite_subject({ site: siteName }, { locale }),
      html: accountEmailHtml({
        locale,
        title: m.auth_invite_join_title({ site: siteName }, { locale }),
        body: `${intro} ${m.mail_invite_body({ days }, { locale })}`,
        action: { label: m.mail_invite_action({}, { locale }), href: link },
        footer
      }),
      text: `${intro}\n\n${m.mail_invite_text({ days }, { locale })}\n${link}\n\n${footer}`
    },
    'Email d’invitation'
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
      subject,
      html: orderEmailHtml({ locale, siteName: args.siteName, title: subject, intro, lines: args.lines, totals: args.totals, links: [{ label: m.mail_neworder_action({}, { locale }), href: args.adminUrl }], footer: '' }),
      text: [subject, '', intro, '', ...orderTextLines(locale, args.lines, args.totals), '', args.adminUrl].join('\n')
    },
    'Notification de commande'
  );
}

function accountEmailHtml(args: {
  locale: Locale;
  title: string;
  body: string;
  action?: { label: string; href: string };
  footer: string;
}): string {
  const button = args.action
    ? `<p style="margin:0 0 24px;"><a href="${escapeHtml(args.action.href)}" style="display:inline-block;background:#141416;color:#ffffff;font-size:15px;font-weight:600;text-decoration:none;border-radius:12px;padding:14px 22px;">${escapeHtml(args.action.label)}</a></p>
        <p style="margin:0 0 24px;font-size:12px;line-height:1.6;color:#94a3b8;word-break:break-all;">${escapeHtml(args.action.href)}</p>`
    : '';
  return `<!doctype html>
<html lang="${args.locale}">
  <body style="margin:0;background:#0a0a0a;font-family:ui-sans-serif,system-ui,-apple-system,sans-serif;">
    <div style="max-width:480px;margin:0 auto;padding:40px 24px;">
      <div style="background:#ffffff;border-radius:16px;padding:36px 32px;box-shadow:0 24px 70px rgba(0,0,0,0.35);">
        <p style="margin:0 0 8px;font-size:13px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#6366f1;">LightFrame</p>
        <h1 style="margin:0 0 8px;font-size:22px;font-weight:800;letter-spacing:-0.02em;color:#0f172a;">${escapeHtml(args.title)}</h1>
        <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#64748b;">${escapeHtml(args.body)}</p>
        ${button}
        <p style="margin:0;font-size:13px;line-height:1.6;color:#94a3b8;">${escapeHtml(args.footer)}</p>
      </div>
    </div>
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
