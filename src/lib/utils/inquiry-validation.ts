/**
 * LIGHTFRAME — Validation des demandes d'intérêt.
 *
 * Module pur (aucune dépendance base ou framework) : utilisable côté serveur
 * comme côté client, et testable isolément.
 */

import { FALLBACK_LANG, publicText } from '#lib/content-i18n/public-text.js';
import type { CreateInquiryPayload, InquirySubjectType } from '#lib/types/inquiry.js';

export const INQUIRY_SUBJECT_TYPES: InquirySubjectType[] = [
  'artwork',
  'artist',
  'exhibition',
  'contact'
];

/** Bornes de taille : protègent la base d'un envoi abusif. */
export const INQUIRY_LIMITS = {
  name: 120,
  email: 200,
  phone: 40,
  message: 4000,
  subjectLabel: 200,
  sourcePath: 300
} as const;

/** Validation minimale mais stricte (la délivrabilité réelle est vérifiée à l'envoi). */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export interface InquiryValidationResult {
  ok: boolean;
  errors: Record<string, string>;
}

/** Coupe et nettoie une valeur libre venue du formulaire. */
export function trimTo(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/** Vérifie les champs saisis par l'internaute. Messages destinés à l'affichage. */
export function validateInquiry(input: Partial<CreateInquiryPayload>, lang: string = FALLBACK_LANG): InquiryValidationResult {
  const errors: Record<string, string> = {};

  const name = trimTo(input.name, INQUIRY_LIMITS.name);
  if (name.length < 2) errors.name = publicText(lang, 'errName');

  const email = trimTo(input.email, INQUIRY_LIMITS.email);
  if (!EMAIL_RE.test(email)) errors.email = publicText(lang, 'errEmail');

  if (input.subject_type && !INQUIRY_SUBJECT_TYPES.includes(input.subject_type)) {
    errors.subject_type = publicText(lang, 'errSubject');
  }

  return { ok: Object.keys(errors).length === 0, errors };
}
