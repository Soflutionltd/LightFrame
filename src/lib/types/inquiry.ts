/**
 * LIGHTFRAME — Demandes d'intérêt (leads) envoyées depuis un site public.
 *
 * Table `inquiries` (migration 0005). Écriture depuis le formulaire public,
 * lecture depuis l'admin.
 */

/** Nature du sujet sur lequel porte la demande. */
export type InquirySubjectType = 'artwork' | 'artist' | 'exhibition' | 'contact';

/** Cycle de vie côté galerie. */
export type InquiryStatus = 'new' | 'read' | 'answered' | 'archived';

/** Contrôle anti-robots à l'envoi (migration 0010). */
export type InquiryBotCheck = 'skipped' | 'passed' | 'unverified';

export interface Inquiry {
  id: string;
  site_id: string;
  subject_type: InquirySubjectType;
  /** Id de l'œuvre / item concerné (null pour un contact général). */
  subject_id: string | null;
  /** Libellé figé à l'envoi : reste lisible même si le sujet est supprimé. */
  subject_label: string;
  name: string;
  email: string;
  phone: string;
  message: string;
  /** Chemin de la page d'origine (traçabilité). */
  source_path: string;
  status: InquiryStatus;
  bot_check: InquiryBotCheck;
  created_at: string;
  updated_at: string;
}

export interface CreateInquiryPayload {
  site_id: string;
  subject_type: InquirySubjectType;
  subject_id?: string | null;
  subject_label?: string;
  name: string;
  email: string;
  phone?: string;
  message?: string;
  source_path?: string;
  bot_check?: InquiryBotCheck;
}
