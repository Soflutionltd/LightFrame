/**
 * LIGHTFRAME — Demandes d'intérêt (leads) du site public.
 *
 * Table `inquiries` (migration 0005), propre au store D1. Ce module reste hors
 * de `DatabaseAdapter` : le chemin Supabase historique n'a pas cette table, et
 * un adaptateur qui ne peut pas honorer l'écriture n'a pas à l'exposer.
 *
 * Écriture appelée depuis le formulaire public (action serveur), lecture depuis
 * l'admin. Les entrées viennent d'internautes anonymes : tout est validé et
 * borné ici, jamais côté client.
 */

import { getServerD1 } from '#lib/db/server.js';
import { INQUIRY_LIMITS as LIMITS, trimTo, validateInquiry } from '#lib/utils/inquiry-validation.js';
import type {
  CreateInquiryPayload,
  Inquiry,
  InquiryBotCheck,
  InquiryStatus,
  InquirySubjectType
} from '#lib/types/inquiry.js';

export { validateInquiry };
export type { InquiryValidationResult } from '#lib/utils/inquiry-validation.js';

type Row = Record<string, unknown>;

/**
 * Enregistre une demande. Lève si D1 est absent : une demande perdue
 * silencieusement serait pire qu'une erreur visible.
 */
export async function createInquiry(
  payload: CreateInquiryPayload
): Promise<Inquiry> {
  const db = getServerD1();
  if (!db) {
    throw new Error(
      'Demandes indisponibles : cette instance n’a pas de base D1 (binding CONTENT_DB/AUTH_DB).'
    );
  }

  const { ok, errors } = validateInquiry(payload);
  if (!ok) {
    throw new Error(`Demande invalide : ${Object.values(errors).join(' ')}`);
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const subjectType: InquirySubjectType = payload.subject_type ?? 'contact';

  const row: Inquiry = {
    id,
    site_id: payload.site_id,
    subject_type: subjectType,
    subject_id: payload.subject_id ?? null,
    subject_label: trimTo(payload.subject_label, LIMITS.subjectLabel),
    name: trimTo(payload.name, LIMITS.name),
    email: trimTo(payload.email, LIMITS.email).toLowerCase(),
    phone: trimTo(payload.phone, LIMITS.phone),
    message: trimTo(payload.message, LIMITS.message),
    source_path: trimTo(payload.source_path, LIMITS.sourcePath),
    status: 'new',
    bot_check: payload.bot_check ?? 'skipped',
    created_at: now,
    updated_at: now
  };

  await db
    .prepare(
      `INSERT INTO inquiries
         (id, site_id, subject_type, subject_id, subject_label, name, email, phone,
          message, source_path, status, bot_check, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      row.id,
      row.site_id,
      row.subject_type,
      row.subject_id,
      row.subject_label,
      row.name,
      row.email,
      row.phone,
      row.message,
      row.source_path,
      row.status,
      row.bot_check,
      row.created_at,
      row.updated_at
    )
    .run();

  return row;
}

/**
 * Détecte un renvoi identique récent (double-clic, robot qui reposte).
 * Compare l'expéditeur et le sujet sur une fenêtre courte.
 */
export async function hasRecentDuplicate(
  siteId: string,
  email: string,
  subjectId: string | null,
  subjectLabel: string,
  withinMinutes = 5
): Promise<boolean> {
  const db = getServerD1();
  if (!db) return false;

  const since = new Date(Date.now() - withinMinutes * 60_000).toISOString();
  const row = await db
    .prepare(
      `SELECT 1 AS x FROM inquiries
       WHERE site_id = ? AND email = ? AND created_at > ?
         AND ((subject_id IS NULL AND ? IS NULL) OR subject_id = ?)
         AND COALESCE(subject_label, '') = ?
       LIMIT 1`
    )
    .bind(siteId, email.trim().toLowerCase(), since, subjectId, subjectId, subjectLabel)
    .first<Row>();

  return row !== null;
}

function mapInquiry(r: Row): Inquiry {
  return {
    id: String(r.id),
    site_id: String(r.site_id),
    subject_type: String(r.subject_type ?? 'contact') as InquirySubjectType,
    subject_id: r.subject_id != null ? String(r.subject_id) : null,
    subject_label: r.subject_label != null ? String(r.subject_label) : '',
    name: String(r.name ?? ''),
    email: String(r.email ?? ''),
    phone: r.phone != null ? String(r.phone) : '',
    message: r.message != null ? String(r.message) : '',
    source_path: r.source_path != null ? String(r.source_path) : '',
    status: String(r.status ?? 'new') as InquiryStatus,
    bot_check: String(r.bot_check ?? 'skipped') as InquiryBotCheck,
    created_at: String(r.created_at ?? ''),
    updated_at: String(r.updated_at ?? '')
  };
}

/** Nombre de demandes pas encore lues (tableau de bord). */
export async function countNewInquiries(siteId: string): Promise<number> {
  const db = getServerD1();
  if (!db) return 0;
  const row = await db
    .prepare("SELECT COUNT(*) AS total FROM inquiries WHERE site_id = ? AND status = 'new'")
    .bind(siteId)
    .first<{ total: number }>();
  return row?.total ?? 0;
}

/** Demandes d'un site, plus récentes d'abord (admin). */
export async function listInquiries(
  siteId: string,
  limit = 200
): Promise<Inquiry[]> {
  const db = getServerD1();
  if (!db) return [];

  const { results } = await db
    .prepare(
      `SELECT id, site_id, subject_type, subject_id, subject_label, name, email, phone,
              message, source_path, status, bot_check, created_at, updated_at
       FROM inquiries
       WHERE site_id = ?
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .bind(siteId, limit)
    .all<Row>();

  return (results ?? []).map(mapInquiry);
}
