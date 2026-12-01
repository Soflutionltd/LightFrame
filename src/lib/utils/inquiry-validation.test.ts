import { describe, expect, it } from 'vitest';
import { validateInquiry } from '#lib/utils/inquiry-validation.js';

describe('validateInquiry', () => {
  it('accepte une demande complète', () => {
    const result = validateInquiry({
      name: 'Antoine Pinelli',
      email: 'antoine@example.com',
      message: 'Cette œuvre m’intéresse.',
      subject_type: 'artwork'
    });
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual({});
  });

  it('accepte un message vide (champ facultatif)', () => {
    expect(validateInquiry({ name: 'Ana', email: 'ana@example.com' }).ok).toBe(true);
  });

  it('refuse un nom trop court', () => {
    const result = validateInquiry({ name: 'A', email: 'a@example.com' });
    expect(result.ok).toBe(false);
    expect(result.errors.name).toBeDefined();
  });

  it('refuse une adresse email invalide', () => {
    for (const email of ['pas-un-email', 'a@b', 'a@b.', '@example.com', 'a b@example.com']) {
      const result = validateInquiry({ name: 'Camille', email });
      expect(result.ok, email).toBe(false);
      expect(result.errors.email, email).toBeDefined();
    }
  });

  it('refuse un type de demande inconnu', () => {
    const result = validateInquiry({
      name: 'Camille',
      email: 'camille@example.com',
      subject_type: 'spam' as never
    });
    expect(result.ok).toBe(false);
    expect(result.errors.subject_type).toBeDefined();
  });
});
