/**
 * LIGHTFRAME - Domaine : erreurs du contrôle horaire, enregistrées en codes et mises en phrase
 * dans la langue de qui les lit. Un texte libre (service central, ancienne ligne) s'affiche tel quel.
 */
import { m } from '#lib/paraglide/messages.js';
import { getLocale, type Locale } from '#lib/i18n.js';
import type { DomainIssue } from '#lib/types/domains.js';

export function domainIssueText(issue: DomainIssue | string, locale: Locale = getLocale()): string {
	if (typeof issue === 'string') return issue;
	const options = { locale };
	switch (issue.code) {
		case 'dns_status':
			return m.domain_issue_dns(issue.params, options);
		case 'iana_unreachable':
			return m.domain_issue_iana(issue.params, options);
		case 'no_rdap':
			return m.domain_issue_no_rdap(issue.params, options);
		case 'rdap_status':
			return m.domain_issue_rdap_status(issue.params, options);
		case 'rdap_not_found':
			return m.domain_issue_rdap_not_found(issue.params, options);
		case 'text':
			return issue.params.text;
	}
}

export function domainIssuesText(issues: DomainIssue[] | string, locale: Locale = getLocale()): string {
	return typeof issues === 'string' ? issues : issues.map((issue) => domainIssueText(issue, locale)).join(' ');
}

/** `last_error` : liste JSON de codes, ou texte d'avant le passage aux codes. */
export function parseDomainIssues(raw: string | null): DomainIssue[] | string | null {
	if (!raw) return null;
	if (!raw.startsWith('[')) return raw;
	try {
		const issues = JSON.parse(raw) as DomainIssue[];
		return Array.isArray(issues) && issues.length ? issues : null;
	} catch {
		return raw;
	}
}
