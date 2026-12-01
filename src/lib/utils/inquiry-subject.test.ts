import { describe, expect, it } from 'vitest';
import { inquiryHref, subjectFromUrl } from './inquiry-subject';

describe('sujet d’une demande passé par l’adresse', () => {
	it('fait l’aller-retour entre le bouton de la fiche et le formulaire', () => {
		const subject = 'Hom Nguyen, n° 7, Icare, 2022, 162 x 130 cm';
		const href = inquiryHref('', subject);
		expect(href.endsWith('#lf-inquiry')).toBe(true);
		expect(subjectFromUrl(new URL(href, 'https://site.example/artistes/hom-nguyen'))).toBe(subject);
	});

	it('vise la page du formulaire quand il est ailleurs, sans garder ses paramètres ni son ancre', () => {
		expect(inquiryHref('/contact?x=1#haut', 'Icare')).toBe('/contact?subject=Icare#lf-inquiry');
		expect(inquiryHref('contact', 'Icare')).toBe('/contact?subject=Icare#lf-inquiry');
	});

	it('borne et nettoie ce que le visiteur écrit dans l’adresse', () => {
		const long = new URL(`https://site.example/?subject=${'a'.repeat(500)}`);
		expect(subjectFromUrl(long)).toHaveLength(200);
		expect(subjectFromUrl(new URL('https://site.example/?subject=%20Icare%0A%0A2022%20'))).toBe('Icare 2022');
		expect(subjectFromUrl(new URL('https://site.example/?subject=Icare%E2%80%AE%002022'))).toBe('Icare 2022');
		expect(subjectFromUrl(new URL('https://site.example/'))).toBe('');
	});
});
