import { m } from '#lib/paraglide/messages.js';

/** Rôles d'un membre sur un site (table `site_members`), du plus faible au plus fort. */
export const SITE_ROLES = ['author', 'editor', 'admin', 'owner'] as const;
export type SiteRole = (typeof SITE_ROLES)[number];

const ROLE_LEVEL: Record<SiteRole, number> = { author: 20, editor: 30, admin: 40, owner: 50 };

export function roleAtLeast(role: SiteRole, min: SiteRole): boolean {
	return ROLE_LEVEL[role] >= ROLE_LEVEL[min];
}

export const SITE_ROLE_LABELS: Record<SiteRole, string> = {
	get owner() {
		return m.role_owner();
	},
	get admin() {
		return m.role_admin();
	},
	get editor() {
		return m.role_editor();
	},
	get author() {
		return m.role_author();
	}
};

export const SITE_ROLE_DESCRIPTIONS: Record<SiteRole, string> = {
	get owner() {
		return m.role_desc_owner();
	},
	get admin() {
		return m.role_desc_admin();
	},
	get editor() {
		return m.role_desc_editor();
	},
	get author() {
		return m.role_desc_author();
	}
};

/** Un membre ne gère (modifier/retirer) que les rôles strictement inférieurs au sien ; le propriétaire ne se donne pas. */
export function canManageRole(actor: SiteRole, target: SiteRole): boolean {
	return target !== 'owner' && ROLE_LEVEL[target] < ROLE_LEVEL[actor];
}

/** Un administrateur peut aussi attribuer le rôle administrateur (invitation ou promotion), jamais propriétaire. */
export function canAssignRole(actor: SiteRole, target: SiteRole): boolean {
	if (target === 'owner') return false;
	if (actor === 'admin' && target === 'admin') return true;
	return canManageRole(actor, target);
}

export function assignableRoles(actor: SiteRole): SiteRole[] {
	return SITE_ROLES.filter((role) => canAssignRole(actor, role)).reverse();
}
