/**
 * LIGHTFRAME - Sécurité : mise en phrase d'un constat du contrôle, dans la langue de qui le lit
 * (l'administrateur à l'écran, le propriétaire dans l'e-mail d'alerte).
 */
import { m } from '#lib/paraglide/messages.js';
import { getLocale, inSentence, type Locale } from '#lib/i18n.js';
import type { FindingContentKind, ScanFinding, SuspiciousCodeKind } from '#lib/types/security.js';

type Options = { locale: Locale };

const KIND_LABELS: Record<FindingContentKind, (options: Options) => string> = {
	page: (options) => m.sec_kind_page({}, options),
	post: (options) => m.sec_kind_post({}, options),
	artwork: (options) => m.sec_kind_artwork({}, options),
	menu: (options) => m.sec_kind_menu({}, options),
	collection_item: (options) => m.sec_kind_collection_item({}, options)
};

const CODE_LABELS: Record<SuspiciousCodeKind, (options: Options) => string> = {
	script: (options) => m.sec_code_script({}, options),
	javascript_url: (options) => m.sec_code_javascript_url({}, options),
	event_handler: (options) => m.sec_code_event_handler({}, options),
	embed: (options) => m.sec_code_embed({}, options),
	iframe: (options) => m.sec_code_iframe({}, options)
};

const ROLE_LABELS: Record<string, (options: Options) => string> = {
	owner: (options) => m.role_owner({}, options),
	admin: (options) => m.role_admin({}, options),
	editor: (options) => m.role_editor({}, options),
	author: (options) => m.role_author({}, options)
};

function countryLabel(code: string, locale: Locale): string {
	try {
		return new Intl.DisplayNames([locale], { type: 'region' }).of(code) ?? code;
	} catch {
		return code;
	}
}

export function findingText(finding: ScanFinding, locale: Locale = getLocale()): { title: string; detail: string } {
	if (finding.code === undefined) return { title: finding.title, detail: finding.detail };
	const options: Options = { locale };
	const list = (items: string[]) => new Intl.ListFormat(locale, { type: 'conjunction' }).format(items);
	switch (finding.code) {
		case 'content_code': {
			const { kind, name, pattern } = finding.params;
			return {
				title: m.sec_f_content_title({}, options),
				detail: m.sec_f_content_detail({ kind: KIND_LABELS[kind](options), name, pattern: CODE_LABELS[pattern](options) }, options)
			};
		}
		case 'members_without_2fa':
			return {
				title: m.sec_f_no2fa_title({ count: finding.params.count }, options),
				detail: m.sec_f_no2fa_detail({ emails: finding.params.emails.join(', ') }, options)
			};
		case 'new_member': {
			const role = ROLE_LABELS[finding.params.role];
			return {
				title: m.sec_f_new_member_title({}, options),
				detail: m.sec_f_new_member_detail(
					{ email: finding.params.email, role: role ? inSentence(role(options), locale) : finding.params.role },
					options
				)
			};
		}
		case 'new_api_key':
			return { title: m.sec_f_new_key_title({}, options), detail: m.sec_f_new_key_detail(finding.params, options) };
		case 'stale_api_key':
			return { title: m.sec_f_stale_key_title({}, options), detail: m.sec_f_stale_key_detail(finding.params, options) };
		case 'forbidden_media':
			return { title: m.sec_f_media_title({}, options), detail: m.sec_f_media_detail(finding.params, options) };
		case 'login_spike': {
			const { count, countries } = finding.params;
			return {
				title: m.sec_f_login_spike_title({}, options),
				detail: countries.length
					? m.sec_f_login_spike_detail_from({ count, countries: list(countries.map((code) => countryLabel(code, locale))) }, options)
					: m.sec_f_login_spike_detail({ count }, options)
			};
		}
		case 'uploads_refused':
			return { title: m.sec_f_uploads_title({}, options), detail: m.sec_f_uploads_detail(finding.params, options) };
		case 'twofa_disabled':
		case 'email_changed': {
			const email = finding.params.email ?? m.sec_unknown_account({}, options);
			const country = finding.params.country;
			return {
				title: finding.code === 'twofa_disabled' ? m.sec_ev_twofa_disabled({}, options) : m.sec_f_email_changed_title({}, options),
				detail: country
					? m.sec_f_account_detail_from({ email, country: countryLabel(country, locale) }, options)
					: m.sec_f_account_detail({ email }, options)
			};
		}
		case 'new_country':
			return {
				title: m.sec_f_new_country_title({}, options),
				detail: m.sec_f_new_country_detail({ email: finding.params.email, country: countryLabel(finding.params.country, locale) }, options)
			};
		case 'domain_down': {
			const { host, count, error, status } = finding.params;
			const reason = error ?? m.sec_f_http_status({ status: status ?? '-' }, options);
			return { title: m.sec_f_domain_down_title({ host }, options), detail: m.sec_f_domain_down_detail({ count, reason }, options) };
		}
		case 'domain_ns_changed': {
			const { host, found, expected } = finding.params;
			return {
				title: m.sec_f_ns_title({}, options),
				detail: m.sec_f_ns_detail({ host, found: found.join(', '), expected: expected.join(', ') }, options)
			};
		}
		case 'resend_revoked':
			return { title: m.sec_f_resend_title({}, options), detail: m.sec_f_resend_detail({}, options) };
		case 'domain_mx_changed': {
			const none = m.sec_f_none({}, options);
			const { before, after } = finding.params;
			return {
				title: m.sec_f_mx_title({}, options),
				detail: m.sec_f_mx_detail({ before: before.join(', ') || none, after: after.join(', ') || none }, options)
			};
		}
		case 'domain_expiry': {
			const { host, days, registrar } = finding.params;
			return {
				title:
					days < 0
						? m.sec_f_expired({ host }, options)
						: days === 0
							? m.sec_f_expires_today({ host }, options)
							: m.sec_f_expires_in({ count: days, host }, options),
				detail: registrar ? m.sec_f_renew_at({ registrar }, options) : m.sec_f_renew({}, options)
			};
		}
	}
}
