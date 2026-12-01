import { describe, expect, it } from 'vitest';
import { domainIssueText, domainIssuesText, parseDomainIssues } from './domain-issues';
import type { DomainIssue } from '#lib/types/domains.js';

describe('erreurs du contrôle de domaine', () => {
	it('met chaque code en phrase dans la langue demandée', () => {
		const issue: DomainIssue = { code: 'rdap_status', params: { extension: 'fr', status: 503, name: 'galerie-exemple.fr' } };
		expect(domainIssueText(issue, 'fr')).toBe('Registre des domaines en .fr : réponse 503 pour galerie-exemple.fr.');
		expect(domainIssueText(issue, 'de')).toBe('Register der .fr-Domains: Antwort 503 für galerie-exemple.fr.');
		expect(domainIssueText({ code: 'no_rdap', params: { extension: 'es' } }, 'en')).toBe('.es domains do not publish their expiry date.');
	});

	it('affiche tel quel le texte libre du service central', () => {
		expect(domainIssueText({ code: 'text', params: { text: 'Zone introuvable.' } }, 'it')).toBe('Zone introuvable.');
	});

	it('relit la liste enregistrée et garde lisible le texte d’avant les codes', () => {
		const stored: DomainIssue[] = [
			{ code: 'dns_status', params: { status: 502, name: 'galerie-exemple.fr' } },
			{ code: 'iana_unreachable', params: { status: 500 } }
		];
		const parsed = parseDomainIssues(JSON.stringify(stored));
		expect(parsed).toEqual(stored);
		expect(domainIssuesText(parsed ?? [], 'en')).toBe(
			'Public DNS: response 502 for galerie-exemple.fr. Registry directory (IANA) unreachable: response 500.'
		);
		expect(parseDomainIssues('DNS public : réponse 502 pour galerie-exemple.fr.')).toBe('DNS public : réponse 502 pour galerie-exemple.fr.');
		expect(parseDomainIssues('[texte abîmé')).toBe('[texte abîmé');
		expect(parseDomainIssues(null)).toBeNull();
	});
});
