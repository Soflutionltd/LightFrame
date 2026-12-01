import { describe, expect, it } from 'vitest';
import {
	acceptInvitation,
	cancelInvitation,
	changeMemberRole,
	findInvitation,
	inviteMember,
	listPendingInvitations,
	listSiteMembers,
	removeMember,
	transferOwnership
} from './site-members';
import { assignableRoles, canManageRole } from '#lib/utils/site-roles.js';
import { memoryD1 } from '../../test/memory-d1';

const SITE = { id: 's1', user_id: 'u-owner' };
const OWNER = { userId: 'u-owner', role: 'owner' as const };
const ADMIN = { userId: 'u-admin', role: 'admin' as const };

function seed() {
	const db = memoryD1(['0000_auth.sql', '0001_init.sql', '0009_site_members.sql', '0018_site_invitations.sql', '0033_mcp_autonomy.sql', '0036_assistant_site_grants.sql']);
	const user = db.raw.prepare('INSERT INTO user (id, name, email) VALUES (?, ?, ?)');
	user.run('u-owner', 'Propriétaire', 'owner@exemple.fr');
	user.run('u-admin', 'Admin', 'admin@exemple.fr');
	user.run('u-author', 'Autrice', 'author@exemple.fr');
	user.run('u-outside', '', 'outside@exemple.fr');
	const member = db.raw.prepare('INSERT INTO site_members (id, site_id, user_id, role) VALUES (?, ?, ?, ?)');
	member.run('m1', 's1', 'u-admin', 'admin');
	member.run('m2', 's1', 'u-author', 'author');
	db.raw
		.prepare("INSERT INTO session (id, expiresAt, token, userId, updatedAt) VALUES ('se1', '2027-01-01', 't1', 'u-author', '2026-10-29 08:00:00')")
		.run();
	return { db, dbs: { content: db, auth: db } };
}

const roleOf = (db: ReturnType<typeof seed>['db'], userId: string) =>
	(db.raw.prepare('SELECT role FROM site_members WHERE site_id = ? AND user_id = ?').get('s1', userId) as { role: string } | undefined)?.role;

describe('rôles gérables', () => {
	it('seuls les rôles inférieurs au sien, jamais propriétaire', () => {
		expect(assignableRoles('owner')).toEqual(['admin', 'editor', 'author']);
		expect(assignableRoles('admin')).toEqual(['editor', 'author']);
		expect(canManageRole('admin', 'admin')).toBe(false);
		expect(canManageRole('owner', 'owner')).toBe(false);
	});
});

describe('membres du site', () => {
	it('liste le propriétaire même sans ligne, avec la dernière activité', async () => {
		const { dbs } = seed();
		const members = await listSiteMembers(dbs, SITE);
		expect(members.map((m) => [m.userId, m.role])).toEqual([
			['u-owner', 'owner'],
			['u-admin', 'admin'],
			['u-author', 'author']
		]);
		expect(members[2].lastActiveAt).toBe('2026-10-29 08:00:00');
		expect(members[0].lastActiveAt).toBeNull();
	});

	it('protège le propriétaire, ses pairs et soi-même', async () => {
		const { db } = seed();
		await expect(changeMemberRole(db, SITE, ADMIN, 'u-owner', 'author')).rejects.toThrow('Votre rôle');
		await expect(removeMember(db, SITE, OWNER, 'u-owner')).rejects.toThrow('propre accès');
		await expect(removeMember(db, SITE, ADMIN, 'u-admin')).rejects.toThrow('propre accès');
		await expect(changeMemberRole(db, SITE, ADMIN, 'u-author', 'admin')).rejects.toThrow('Rôle non autorisé');
		await expect(changeMemberRole(db, SITE, ADMIN, 'u-outside', 'editor')).rejects.toThrow('pas membre');
		const otherAdmin = { userId: 'u-other', role: 'admin' as const };
		await expect(removeMember(db, SITE, otherAdmin, 'u-admin')).rejects.toThrow('Votre rôle');
	});

	it('change le rôle et retire un membre de rang inférieur', async () => {
		const { db } = seed();
		await changeMemberRole(db, SITE, ADMIN, 'u-author', 'editor');
		expect(roleOf(db, 'u-author')).toBe('editor');
		await changeMemberRole(db, SITE, OWNER, 'u-author', 'admin');
		expect(roleOf(db, 'u-author')).toBe('admin');
		await removeMember(db, SITE, OWNER, 'u-author');
		expect(roleOf(db, 'u-author')).toBeUndefined();
	});

	it('retire aussi l’accès de ses assistants IA à ce site', async () => {
		const { db } = seed();
		const grant = db.raw.prepare("INSERT INTO assistant_site_grants (site_id, user_id, client_id, granted_at, granted_by) VALUES (?, ?, 'claude', '2026-11-20', ?)");
		grant.run('s1', 'u-author', 'u-author');
		grant.run('s2', 'u-author', 'u-author');
		await removeMember(db, SITE, OWNER, 'u-author');
		const left = db.raw.prepare('SELECT site_id FROM assistant_site_grants').all() as Array<{ site_id: string }>;
		expect(left.map((row) => row.site_id)).toEqual(['s2']);
	});
});

describe('invitations', () => {
	it('donne l’accès tout de suite à un compte existant', async () => {
		const { db, dbs } = seed();
		expect(await inviteMember(dbs, SITE, ADMIN, ' Outside@Exemple.fr ', 'editor')).toEqual({ kind: 'added', email: 'outside@exemple.fr' });
		expect(roleOf(db, 'u-outside')).toBe('editor');
		await expect(inviteMember(dbs, SITE, ADMIN, 'author@exemple.fr', 'author')).rejects.toThrow('déjà membre');
	});

	it('refuse une adresse ou un rôle invalide', async () => {
		const { dbs } = seed();
		await expect(inviteMember(dbs, SITE, ADMIN, 'pas-une-adresse', 'author')).rejects.toThrow('Adresse');
		await expect(inviteMember(dbs, SITE, ADMIN, 'new@exemple.fr', 'admin')).rejects.toThrow('Rôle');
		await expect(inviteMember(dbs, SITE, ADMIN, 'new@exemple.fr', 'owner')).rejects.toThrow('Rôle');
	});

	it('crée un lien à usage unique, remplacé par une nouvelle invitation', async () => {
		const { db, dbs } = seed();
		const first = await inviteMember(dbs, SITE, ADMIN, 'new@exemple.fr', 'author');
		const second = await inviteMember(dbs, SITE, ADMIN, 'new@exemple.fr', 'editor');
		if (first.kind !== 'invited' || second.kind !== 'invited') throw new Error('invitation attendue');

		expect(await findInvitation(db, first.token)).toBeNull();
		const invitation = await findInvitation(db, second.token);
		expect(invitation).toMatchObject({ siteId: 's1', email: 'new@exemple.fr', role: 'editor' });
		expect(await listPendingInvitations(db, 's1')).toHaveLength(1);
		const stored = db.raw.prepare('SELECT token_hash FROM site_invitations').get() as { token_hash: string };
		expect(stored.token_hash).not.toBe(second.token);

		db.raw.prepare("INSERT INTO user (id, name, email) VALUES ('u-new', 'Nouvelle', 'new@exemple.fr')").run();
		await acceptInvitation(db, invitation!, 'u-new');
		expect(roleOf(db, 'u-new')).toBe('editor');
		expect(await findInvitation(db, second.token)).toBeNull();
		await expect(acceptInvitation(db, invitation!, 'u-new')).rejects.toThrow('déjà été utilisée');
	});

	it('n’accepte plus un lien expiré ou annulé', async () => {
		const { db, dbs } = seed();
		const old = await inviteMember(dbs, SITE, ADMIN, 'late@exemple.fr', 'author', new Date('2026-01-01T00:00:00Z'));
		if (old.kind !== 'invited') throw new Error('invitation attendue');
		expect(await findInvitation(db, old.token, new Date('2026-01-09T00:00:00Z'))).toBeNull();
		expect(await findInvitation(db, old.token, new Date('2026-01-06T00:00:00Z'))).not.toBeNull();

		const fresh = await inviteMember(dbs, SITE, ADMIN, 'cancel@exemple.fr', 'author');
		if (fresh.kind !== 'invited') throw new Error('invitation attendue');
		const [pending] = await listPendingInvitations(db, 's1');
		await cancelInvitation(db, 'autre-site', pending.id);
		expect(await findInvitation(db, fresh.token)).not.toBeNull();
		await cancelInvitation(db, 's1', pending.id);
		expect(await findInvitation(db, fresh.token)).toBeNull();
		expect(await findInvitation(db, 'trop-court')).toBeNull();
	});
});

describe('transfert de propriété', () => {
	const NAMED = { ...SITE, name: 'La Galerie' };

	function seedSite() {
		const seeded = seed();
		seeded.db.raw.prepare("INSERT INTO sites (id, user_id, name, slug) VALUES ('s1', 'u-owner', 'La Galerie', 'galerie')").run();
		const grant = seeded.db.raw.prepare("INSERT INTO assistant_site_grants (site_id, user_id, client_id, granted_at, granted_by) VALUES ('s1', ?, 'claude', '2026-11-20', ?)");
		grant.run('u-owner', 'u-owner');
		grant.run('u-admin', 'u-admin');
		seeded.db.raw.prepare("INSERT INTO mcp_autonomy (user_id, site_id, until, updated_at) VALUES ('u-owner', 's1', NULL, '2026-11-20')").run();
		return seeded;
	}

	const ownerOf = (db: ReturnType<typeof seed>['db']) => (db.raw.prepare("SELECT user_id FROM sites WHERE id = 's1'").get() as { user_id: string }).user_id;
	const grantsOf = (db: ReturnType<typeof seed>['db']) =>
		(db.raw.prepare("SELECT user_id FROM assistant_site_grants WHERE site_id = 's1' ORDER BY user_id").all() as Array<{ user_id: string }>).map((row) => row.user_id);

	it('cède le site à un administrateur ; l’ancien propriétaire perd tout accès, ses assistants aussi', async () => {
		const { db } = seedSite();
		await transferOwnership(db, NAMED, OWNER, 'u-admin', ' La Galerie ');
		expect(ownerOf(db)).toBe('u-admin');
		expect(roleOf(db, 'u-admin')).toBeUndefined();
		expect(roleOf(db, 'u-owner')).toBeUndefined();
		expect(roleOf(db, 'u-author')).toBe('author');
		expect(grantsOf(db)).toEqual(['u-admin']);
		expect(db.raw.prepare("SELECT COUNT(*) AS n FROM mcp_autonomy WHERE user_id = 'u-owner'").get()).toEqual({ n: 0 });
	});

	it('refuse tout autre que le propriétaire', async () => {
		const { db } = seedSite();
		await expect(transferOwnership(db, NAMED, ADMIN, 'u-author', 'La Galerie')).rejects.toThrow('Votre rôle');
		expect(ownerOf(db)).toBe('u-owner');
	});

	it('ne cède qu’à un administrateur du site', async () => {
		const { db } = seedSite();
		await expect(transferOwnership(db, NAMED, OWNER, 'u-author', 'La Galerie')).rejects.toThrow('administrateur');
		await expect(transferOwnership(db, NAMED, OWNER, 'u-outside', 'La Galerie')).rejects.toThrow('administrateur');
		expect(ownerOf(db)).toBe('u-owner');
	});

	it('exige le nom du site retapé', async () => {
		const { db } = seedSite();
		await expect(transferOwnership(db, NAMED, OWNER, 'u-admin', 'galerie')).rejects.toThrow('nom du site');
		expect(ownerOf(db)).toBe('u-owner');
	});

	it('ne touche à rien si le site a changé de mains entre-temps', async () => {
		const { db } = seedSite();
		db.raw.prepare("UPDATE sites SET user_id = 'u-other' WHERE id = 's1'").run();
		await expect(transferOwnership(db, NAMED, OWNER, 'u-admin', 'La Galerie')).rejects.toThrow();
		expect(ownerOf(db)).toBe('u-other');
		expect(roleOf(db, 'u-admin')).toBe('admin');
		expect(grantsOf(db)).toEqual(['u-admin', 'u-owner']);
	});
});
