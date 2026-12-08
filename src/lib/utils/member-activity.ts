/**
 * LIGHTFRAME — Types et libellés traduits de la dernière activité d'un membre.
 */
import { m } from '#lib/paraglide/messages.js';

export const MEMBER_ACTIVITY_KINDS = [
	'login',
	'logout',
	'twofa_updated',
	'password_changed',
	'email_changed',
	'sessions_revoked',
	'page_published',
	'page_updated',
	'post_updated',
	'media_updated',
	'menu_updated',
	'collection_updated',
	'styles_updated',
	'settings_updated',
	'members_updated',
	'domain_updated',
	'seo_updated',
	'translations_updated',
	'extensions_updated',
	'backup_updated',
	'security_updated',
	'session'
] as const;

export type MemberActivityKind = (typeof MEMBER_ACTIVITY_KINDS)[number];

const KIND_SET = new Set<string>(MEMBER_ACTIVITY_KINDS);

export function isMemberActivityKind(value: unknown): value is MemberActivityKind {
	return typeof value === 'string' && KIND_SET.has(value);
}

const LABELS: Record<MemberActivityKind, () => string> = {
	login: m.member_act_login,
	logout: m.member_act_logout,
	twofa_updated: m.member_act_twofa_updated,
	password_changed: m.member_act_password_changed,
	email_changed: m.member_act_email_changed,
	sessions_revoked: m.member_act_sessions_revoked,
	page_published: m.member_act_page_published,
	page_updated: m.member_act_page_updated,
	post_updated: m.member_act_post_updated,
	media_updated: m.member_act_media_updated,
	menu_updated: m.member_act_menu_updated,
	collection_updated: m.member_act_collection_updated,
	styles_updated: m.member_act_styles_updated,
	settings_updated: m.member_act_settings_updated,
	members_updated: m.member_act_members_updated,
	domain_updated: m.member_act_domain_updated,
	seo_updated: m.member_act_seo_updated,
	translations_updated: m.member_act_translations_updated,
	extensions_updated: m.member_act_extensions_updated,
	backup_updated: m.member_act_backup_updated,
	security_updated: m.member_act_security_updated,
	session: m.member_act_session
};

export function memberActivityLabel(kind: MemberActivityKind): string {
	return LABELS[kind]();
}
