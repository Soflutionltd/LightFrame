import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
	acceptInvitation,
	cancelInvitation,
	changeMemberRole,
	findInvitation,
	inviteMember,
	listPendingInvitations,
	listSiteMembers,
	removeMember
} from './site-members';
import { assignableRoles, canAssignRole, canManageRole } from '#lib/utils/site-roles.js';
import { memoryD1 } from '../../test/memory-d1';

const SITE = { id: 's1', user_id: 'u-owner', created_at: '2026-09-01 10:00:00' };
const OWNER = { userId: 'u-owner', role: 'owner' as const };
const ADMIN = { userId: 'u-admin', role: 'admin' as const };

function seed() {
	const db = memoryD1(['0000_auth.sql', '0001_init.sql', '0002_two_factor.sql', '0009_site_members.sql', '0015_security.sql', '0018_site_invitations.sql', '0033_mcp_autonomy.sql', '0036_assistant_site_grants.sql', '0048_super_admin_transfers.sql', '0059_user_last_active.sql']);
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
	it('permet à un admin d’attribuer admin sans gérer ses pairs ni le propriétaire', () => {
		expect(assignableRoles('owner')).toEqual(['admin', 'editor', 'author']);
		expect(assignableRoles('admin')).toEqual(['admin', 'editor', 'author']);
		expect(canAssignRole('admin', 'admin')).toBe(true);
		expect(canAssignRole('admin', 'owner')).toBe(false);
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
		expect(members[2].lastActivityKind).toBe('session');
		expect(members[0].lastActiveAt).toBeNull();
		expect(members[0].lastActivityKind).toBeNull();
		expect(members.every((member) => member.twoFactor === false)).toBe(true);
		// Le propriétaire n'a pas de ligne de membre : il l'est depuis la création du site.
		expect(members[0].joinedAt).toBe('2026-09-01 10:00:00');
	});

	it('conserve la dernière activité après déconnexion (sans session en cours)', async () => {
		const { db, dbs } = seed();
		// Propriétaire déconnecté : aucune session, mais une activité enregistrée sur le compte.
		db.raw
			.prepare("UPDATE user SET last_active_at = '2026-12-08T17:35:00.000Z', last_activity_kind = 'logout' WHERE id = 'u-owner'")
			.run();
		// Admin déconnecté sans colonne durable renseignée : reprise depuis le journal de sécurité.
		db.raw
			.prepare(
				"INSERT INTO security_events (id, user_id, email, kind, severity, created_at) VALUES ('ev1', 'u-admin', 'admin@exemple.fr', 'login_success', 'info', '2026-12-08T17:34:00.000Z')"
			)
			.run();
		const members = await listSiteMembers(dbs, SITE);
		expect(members[0]).toMatchObject({
			userId: 'u-owner',
			lastActiveAt: '2026-12-08T17:35:00.000Z',
			lastActivityKind: 'logout'
		});
		expect(members[1]).toMatchObject({
			userId: 'u-admin',
			lastActiveAt: '2026-12-08T17:34:00.000Z',
			lastActivityKind: 'login'
		});
	});

	it('expose l’identifiant du membre quand la migration 0062 est appliquée', async () => {
		const db = memoryD1([
			'0000_auth.sql',
			'0001_init.sql',
			'0002_two_factor.sql',
			'0009_site_members.sql',
			'0015_security.sql',
			'0048_super_admin_transfers.sql',
			'0059_user_last_active.sql',
			'0062_user_identity.sql'
		]);
		db.raw
			.prepare(
				"INSERT INTO user (id, name, email, username, displayUsername, first_name, last_name) VALUES ('u-owner', 'Camille Laurent', 'owner@exemple.fr', 'studio-demo', 'Studio-Demo', 'Camille', 'Laurent')"
			)
			.run();
		const members = await listSiteMembers({ content: db, auth: db }, SITE);
		expect(members[0]).toMatchObject({
			userId: 'u-owner',
			name: 'Camille Laurent',
			username: 'Studio-Demo'
		});
	});

	it('la migration 0063 marque les comptes existants comme vérifiés', () => {
		const db = memoryD1(['0000_auth.sql']);
		db.raw.prepare("INSERT INTO user (id, name, email, emailVerified) VALUES ('u1', 'Ancien', 'ancien@exemple.fr', 0)").run();
		db.raw.prepare("INSERT INTO user (id, name, email, emailVerified) VALUES ('u2', 'Déjà', 'deja@exemple.fr', 1)").run();
		const sql = readFileSync(join(process.cwd(), 'migrations', '0063_existing_users_email_verified.sql'), 'utf8');
		db.raw.exec(sql);
		const rows = db.raw.prepare('SELECT id, emailVerified FROM user ORDER BY id').all() as Array<{ id: string; emailVerified: number }>;
		expect(rows).toEqual([
			{ id: 'u1', emailVerified: 1 },
			{ id: 'u2', emailVerified: 1 }
		]);
	});

	it('date le propriétaire du dernier transfert de propriété abouti', async () => {
		const { db, dbs } = seed();
		const transfer = db.raw.prepare(
			"INSERT INTO super_admin_transfers (id, site_id, from_user_id, to_email, status, created_at, expires_at, closed_at) VALUES (?, 's1', 'u-admin', 'owner@exemple.fr', ?, '2026-12-01', '2026-12-08', ?)"
		);
		transfer.run('t1', 'done', '2026-12-03 21:00:00');
		transfer.run('t2', 'cancelled', '2026-12-04 08:00:00');
		const members = await listSiteMembers(dbs, SITE);
		expect(members[0].joinedAt).toBe('2026-12-03 21:00:00');
	});

	it('protège le propriétaire, ses pairs et soi-même', async () => {
		const { db } = seed();
		await expect(changeMemberRole(db, SITE, ADMIN, 'u-owner', 'author')).rejects.toThrow('Votre rôle');
		await expect(removeMember(db, SITE, OWNER, 'u-owner')).rejects.toThrow('propre accès');
		await expect(removeMember(db, SITE, ADMIN, 'u-admin')).rejects.toThrow('propre accès');
		await expect(changeMemberRole(db, SITE, ADMIN, 'u-author', 'owner')).rejects.toThrow('Rôle non autorisé');
		await expect(changeMemberRole(db, SITE, ADMIN, 'u-outside', 'editor')).rejects.toThrow('pas membre');
		const otherAdmin = { userId: 'u-other', role: 'admin' as const };
		await expect(changeMemberRole(db, SITE, otherAdmin, 'u-admin', 'editor')).rejects.toThrow('Votre rôle');
		await expect(removeMember(db, SITE, otherAdmin, 'u-admin')).rejects.toThrow('Votre rôle');
	});

	it('change le rôle, promeut en admin et retire un membre de rang inférieur', async () => {
		const { db } = seed();
		await changeMemberRole(db, SITE, ADMIN, 'u-author', 'editor');
		expect(roleOf(db, 'u-author')).toBe('editor');
		await changeMemberRole(db, SITE, ADMIN, 'u-author', 'admin');
		expect(roleOf(db, 'u-author')).toBe('admin');
		// Une fois promu admin, seul le propriétaire peut le rétrograder ou le retirer.
		await expect(changeMemberRole(db, SITE, ADMIN, 'u-author', 'editor')).rejects.toThrow('Votre rôle');
		await expect(removeMember(db, SITE, ADMIN, 'u-author')).rejects.toThrow('Votre rôle');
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

	it('refuse une adresse ou un rôle invalide et permet à un admin d’inviter en admin', async () => {
		const { db, dbs } = seed();
		await expect(inviteMember(dbs, SITE, ADMIN, 'pas-une-adresse', 'author')).rejects.toThrow('Adresse');
		await expect(inviteMember(dbs, SITE, ADMIN, 'new@exemple.fr', 'owner')).rejects.toThrow('Rôle');
		const adminInvite = await inviteMember(dbs, SITE, ADMIN, 'co-admin@exemple.fr', 'admin');
		if (adminInvite.kind !== 'invited') throw new Error('invitation attendue');
		expect(await findInvitation(db, adminInvite.token)).toMatchObject({
			siteId: 's1',
			email: 'co-admin@exemple.fr',
			role: 'admin'
		});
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

