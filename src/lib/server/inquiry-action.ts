/**
 * LIGHTFRAME — Action serveur partagée du widget InquiryForm.
 *
 * Montée sur toute route qui affiche le formulaire (fiche œuvre, page contact…)
 * sous le nom `inquiry`, pour que le même widget fonctionne partout.
 *
 * Ordre volontaire : on enregistre d'abord, on notifie ensuite. Une panne
 * d'email ne doit jamais faire perdre un contact commercial.
 */

import { contentLangOf } from '#lib/content-i18n/lang.js';
import { resolveSiteSettings } from '#lib/utils/site-settings.js';
import { env, waitUntil } from 'cloudflare:workers';
import { fail, type ActionFailure } from '@sveltejs/kit';
import { createInquiry, hasRecentDuplicate, validateInquiry } from '#lib/server/inquiries.js';
import { inquiryRecipient, sendInquiryEmail } from '#lib/server/email.js';
import { checkTurnstile } from '#lib/server/turnstile.js';
import { securityDb } from '#lib/server/security/events.js';
import { isLocale, type Locale } from '#lib/i18n.js';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import { recordConversion } from '#lib/server/analytics/conversion.js';
import type { CreateInquiryPayload, InquirySubjectType } from '#lib/types/inquiry.js';
import { resolveFormRecipients } from '#lib/utils/inquiry-recipient.js';
import { INQUIRY_LIMITS, trimTo } from '#lib/utils/inquiry-validation.js';
import type { Block, Site } from '#lib/types/index.js';

const SUBJECT_TYPES: InquirySubjectType[] = ['artwork', 'artist', 'exhibition', 'contact'];

/** Langue de la notification : celle du compte du propriétaire, sinon celle du site, sinon l'anglais. */
async function ownerLocale(site: Site): Promise<Locale> {
  const row = await securityDb()
    ?.prepare('SELECT locale FROM user WHERE id = ?')
    .bind(site.user_id)
    .first<{ locale: string | null }>();
  const preferred = row?.locale ?? site.settings?.language;
  return preferred && isLocale(preferred) ? preferred : 'en';
}

export interface InquiryActionResult {
  inquiry: {
    ok: boolean;
    errors?: Record<string, string>;
    values?: Record<string, string>;
    message?: string;
  };
}

interface HandleInquiryArgs {
  request: Request;
  url: URL;
  site: Site;
  /** Adresse du visiteur, pour rattacher la demande à sa visite dans les statistiques. */
  clientAddress: string;
}

function field(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === 'string' ? value.trim() : '';
}

export async function handleInquiry({
  request,
  url,
  site,
  clientAddress
}: HandleInquiryArgs): Promise<InquiryActionResult | ActionFailure<InquiryActionResult>> {
  const form = await request.formData();

  // Piège à robots : un humain ne remplit jamais ce champ. On répond « ok »
  // sans rien écrire, pour ne pas renseigner le robot sur la détection.
  if (field(form, 'website')) {
    return { inquiry: { ok: true } };
  }

  const rawType = field(form, 'subject_type');
  const subjectType: InquirySubjectType = SUBJECT_TYPES.includes(rawType as InquirySubjectType)
    ? (rawType as InquirySubjectType)
    : 'contact';

  const values = {
    name: field(form, 'name'),
    email: field(form, 'email'),
    phone: field(form, 'phone'),
    message: field(form, 'message'),
    // Rendu au formulaire après un envoi refusé : l'œuvre demandée ne se perd pas.
    subject_label: trimTo(field(form, 'subject_label'), INQUIRY_LIMITS.subjectLabel)
  };

  // Messages dans la langue de la page où le formulaire a été rempli.
  const lang = contentLangOf(url.pathname) ?? resolveSiteSettings(site.settings).language;
  const { ok, errors } = validateInquiry({ ...values, subject_type: subjectType }, lang);
  if (!ok) {
    return fail(400, { inquiry: { ok: false, errors, values } });
  }

  const botCheck = await checkTurnstile({
    env,
    token: field(form, 'cf-turnstile-response'),
    remoteIp: request.headers.get('CF-Connecting-IP')
  });
  if (botCheck === 'rejected') {
    return fail(400, {
      inquiry: {
        ok: false,
        values,
        message: 'La vérification anti-robot n’a pas abouti. Merci de renvoyer le formulaire.'
      }
    });
  }

  const subjectId = field(form, 'subject_id') || null;

  // Deux œuvres demandées coup sur coup par la même personne sont deux demandes : le sujet les distingue.
  if (await hasRecentDuplicate(site.id, values.email, subjectId, values.subject_label)) {
    // Demande déjà reçue : on confirme sans créer de doublon.
    return { inquiry: { ok: true } };
  }

  const customLines: string[] = [];
  for (const [key, rawVal] of form.entries()) {
    if (!key.startsWith('cf_') || typeof rawVal !== 'string') continue;
    const cleaned = rawVal.trim();
    if (!cleaned) continue;
    const label = key.replace(/^cf_\d+_/, '').trim() || key;
    customLines.push(`${label}: ${cleaned}`);
  }
  const combinedMessage = [values.message, ...customLines].filter(Boolean).join('\n');

  const payload: CreateInquiryPayload = {
    site_id: site.id,
    subject_type: subjectType,
    subject_id: subjectId,
    subject_label: values.subject_label,
    name: values.name,
    email: values.email,
    phone: values.phone,
    message: trimTo(combinedMessage, INQUIRY_LIMITS.message),
    source_path: url.pathname,
    bot_check: botCheck
  };

  try {
    await createInquiry(payload);
  } catch (err) {
    console.error('[inquiry] enregistrement échoué', err);
    return fail(500, {
      inquiry: {
        ok: false,
        values,
        message:
          'Votre demande n’a pas pu être enregistrée. Merci de réessayer ou de nous écrire directement.'
      }
    });
  }

  // Les statistiques ne doivent jamais faire échouer ni ralentir une demande.
  const conversion = recordConversion({
    request,
    url,
    siteId: site.id,
    clientAddress,
    goal: 'inquiry',
    label: subjectType
  }).catch((err) => console.error('[inquiry] conversion non comptée', err));
  waitUntil(conversion);

  const blockId = field(form, 'block_id');
  const blockTrees: Array<Block[] | undefined> = [];
  if (blockId && hasD1()) {
    const db = getServerDb();
    const [pages, parts] = await Promise.all([
      db.getPages(site.id).catch(() => []),
      db.getTemplateParts(site.id).catch(() => [])
    ]);
    for (const page of pages) {
      if (page.status === 'published') {
        blockTrees.push(page.published_content?.blocks ?? page.content?.blocks);
      }
    }
    for (const part of parts) {
      if (part.status === 'published') {
        blockTrees.push(part.published_content?.blocks ?? part.content?.blocks);
      }
    }
  }

  const recipients = resolveFormRecipients({
    blockId,
    blockTrees,
    fallbackEmail: site.settings.inquiryEmail || inquiryRecipient(env)
  });
  for (const recipient of recipients) {
    try {
      await sendInquiryEmail({
        to: recipient,
        siteName: site.name,
        subjectLabel: payload.subject_label ?? '',
        name: payload.name,
        email: payload.email,
        phone: payload.phone ?? '',
        message: payload.message ?? '',
        sourceUrl: url.href,
        unverified: botCheck === 'unverified',
        locale: await ownerLocale(site),
        env
      });
    } catch (err) {
      // La demande est déjà en base : elle reste consultable dans l'admin.
      console.error('[inquiry] notification email échouée', err);
    }
  }

  return { inquiry: { ok: true } };
}
