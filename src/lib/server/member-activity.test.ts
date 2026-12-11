import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
	classifyAppActivity,
	classifyAuthActivity,
	recordMemberActivity,
	resolveLatestActivity,
	touchMemberActivity
} from './member-activity';
import { memoryD1 } from '../../test/memory-d1';

describe('classifyAuthActivity', () => {
	it('classe les connexions, déconnexions et changements de sécurité réussis', () => {
		expect(classifyAuthActivity({ authPath: '/sign-in/email', status: 200, body: { user: {} }, enablingTwoFactor: false })).toBe('login');
		expect(classifyAuthActivity({ authPath: '/sign-in/email', status: 200, body: { twoFactorRedirect: true }, enablingTwoFactor: false })).toBeNull();
		expect(classifyAuthActivity({ authPath: '/sign-in/username', status: 200, body: { user: {} }, enablingTwoFactor: false })).toBe('login');
		expect(classifyAuthActivity({ authPath: '/sign-in/username', status: 200, body: { twoFactorRedirect: true }, enablingTwoFactor: false })).toBeNull();
		expect(classifyAuthActivity({ authPath: '/sign-out', status: 200, body: { success: true }, enablingTwoFactor: false })).toBe('logout');
		expect(classifyAuthActivity({ authPath: '/two-factor/verify-totp', status: 200, body: {}, enablingTwoFactor: false })).toBe('login');
		expect(classifyAuthActivity({ authPath: '/two-factor/verify-totp', status: 200, body: {}, enablingTwoFactor: true })).toBe('twofa_updated');
		expect(classifyAuthActivity({ authPath: '/change-password', status: 200, body: {}, enablingTwoFactor: false })).toBe('password_changed');
		expect(classifyAuthActivity({ authPath: '/change-email', status: 200, body: {}, enablingTwoFactor: false })).toBe('email_changed');
		expect(classifyAuthActivity({ authPath: '/revoke-other-sessions', status: 200, body: {}, enablingTwoFactor: false })).toBe('sessions_revoked');
	});

	it('ignore les échecs d’authentification', () => {
		expect(classifyAuthActivity({ authPath: '/sign-in/email', status: 401, body: null, enablingTwoFactor: false })).toBeNull();
		expect(classifyAuthActivity({ authPath: '/two-factor/verify-totp', status: 400, body: null, enablingTwoFactor: false })).toBeNull();
	});
});

describe('classifyAppActivity', () => {
	it('classe les mutations d’administration et d’API par domaine', () => {
		expect(classifyAppActivity({ pathname: '/api/pages/p1/publish', method: 'POST', status: 200 })).toBe('page_published');
		expect(classifyAppActivity({ pathname: '/api/pages/p1', method: 'PATCH', status: 200 })).toBe('page_updated');
		expect(classifyAppActivity({ pathname: '/api/sites/s1/posts/a1', method: 'PUT', status: 200 })).toBe('post_updated');
		expect(classifyAppActivity({ pathname: '/api/sites/s1/media', method: 'POST', status: 201 })).toBe('media_updated');
		expect(classifyAppActivity({ pathname: '/api/sites/s1/menus/m1', method: 'PATCH', status: 200 })).toBe('menu_updated');
		expect(classifyAppActivity({ pathname: '/api/account/two-factor/authenticators', method: 'POST', status: 200 })).toBe('twofa_updated');
		expect(classifyAppActivity({ pathname: '/admin/users', method: 'POST', status: 303 })).toBe('members_updated');
		expect(classifyAppActivity({ pathname: '/app/sites/s1/seo', method: 'POST', status: 200 })).toBe('seo_updated');
		expect(classifyAppActivity({ pathname: '/admin/backups', method: 'POST', status: 200 })).toBe('backup_updated');
	});

	it('ignore les lectures, les erreurs et les battements de présence', () => {
		expect(classifyAppActivity({ pathname: '/admin/pages', method: 'GET', status: 200 })).toBeNull();
		expect(classifyAppActivity({ pathname: '/api/sites/s1/presence', method: 'POST', status: 200 })).toBeNull();
		expect(classifyAppActivity({ pathname: '/api/collect', method: 'POST', status: 200 })).toBeNull();
		expect(classifyAppActivity({ pathname: '/api/pages/p1', method: 'PATCH', status: 403 })).toBeNull();
		expect(classifyAppActivity({ pathname: '/admin/login', method: 'POST', status: 200 })).toBeNull();
	});
});

describe('recordMemberActivity et resolveLatestActivity', () => {
	it('enregistre la dernière action et préserve sa nature lors d’un refresh de session', async () => {
		const db = memoryD1(['0000_auth.sql', '0002_two_factor.sql', '0015_security.sql', '0059_user_last_active.sql']);
		db.raw.prepare("INSERT INTO user (id, name, email) VALUES ('u1', 'Laetitia', 'laetitia@example.com')").run();

		await recordMemberActivity(db, 'u1', 'page_published', new Date('2026-12-08T17:30:00.000Z'));
		await touchMemberActivity(db, 'u1', new Date('2026-12-08T17:40:00.000Z'));

		const row = db.raw.prepare('SELECT last_active_at, last_activity_kind FROM user WHERE id = ?').get('u1') as {
			last_active_at: string;
			last_activity_kind: string;
		};
		expect(row.last_active_at).toBe('2026-12-08T17:40:00.000Z');
		expect(row.last_activity_kind).toBe('page_published');
	});

	it('choisit toujours l’activité la plus récente entre colonne durable, session et journal de sécurité', () => {
		expect(
			resolveLatestActivity({
				storedAt: '2026-12-08T17:35:00.000Z',
				storedKind: 'logout',
				sessionAt: null,
				securityEventAt: '2026-12-08T17:34:00.000Z',
				securityEventKind: 'login_success'
			})
		).toEqual({
			lastActiveAt: '2026-12-08T17:35:00.000Z',
			lastActivityKind: 'logout'
		});

		// Repli sur le journal de sécurité si la session a été effacée et que la colonne durable est vide.
		expect(
			resolveLatestActivity({
				storedAt: null,
				storedKind: null,
				sessionAt: null,
				securityEventAt: '2026-12-08T17:34:27.273Z',
				securityEventKind: 'login_success'
			})
		).toEqual({
			lastActiveAt: '2026-12-08T17:34:27.273Z',
			lastActivityKind: 'login'
		});

		// Normalisation des dates SQLite sans Z face aux dates ISO.
		expect(
			resolveLatestActivity({
				storedAt: '2026-12-08T17:00:00.000Z',
				storedKind: 'login',
				sessionAt: '2026-12-08 17:20:00',
				securityEventAt: null,
				securityEventKind: null
			})
		).toEqual({
			lastActiveAt: '2026-12-08 17:20:00',
			lastActivityKind: 'login'
		});
	});

	it('la migration 0059 reprend correctement les comptes existants depuis session et security_events', () => {
		const db = memoryD1(['0000_auth.sql', '0002_two_factor.sql', '0015_security.sql']);
		db.raw.prepare("INSERT INTO user (id, name, email) VALUES ('u-logged-out', 'Laetitia', 'laetitia@example.com')").run();
		db.raw.prepare("INSERT INTO user (id, name, email) VALUES ('u-active', 'Soflution', 'soflution@example.com')").run();
		db.raw.prepare("INSERT INTO user (id, name, email) VALUES ('u-never', 'Nouveau', 'nouveau@example.com')").run();

		db.raw
			.prepare(
				"INSERT INTO security_events (id, user_id, email, kind, severity, created_at) VALUES ('e1', 'u-logged-out', 'laetitia@example.com', 'twofa_enabled', 'info', '2026-12-08T17:32:00.000Z')"
			)
			.run();
		db.raw
			.prepare(
				"INSERT INTO security_events (id, user_id, email, kind, severity, created_at) VALUES ('e2', 'u-logged-out', 'laetitia@example.com', 'login_success', 'info', '2026-12-08T17:34:27.273Z')"
			)
			.run();
		db.raw
			.prepare(
				"INSERT INTO security_events (id, user_id, email, kind, severity, created_at) VALUES ('e3', 'u-active', 'soflution@example.com', 'login_success', 'info', '2026-12-08T17:00:00.000Z')"
			)
			.run();
		db.raw
			.prepare(
				"INSERT INTO session (id, expiresAt, token, userId, updatedAt) VALUES ('s1', '2027-01-01', 'tok1', 'u-active', '2026-12-08T17:45:00.000Z')"
			)
			.run();

		const sql = readFileSync(join(process.cwd(), 'migrations', '0059_user_last_active.sql'), 'utf8');
		db.raw.exec(sql);

		const rows = db.raw
			.prepare('SELECT id, last_active_at, last_activity_kind FROM user ORDER BY id')
			.all() as Array<{ id: string; last_active_at: string | null; last_activity_kind: string | null }>;
		expect(rows).toEqual([
			{ id: 'u-active', last_active_at: '2026-12-08T17:45:00.000Z', last_activity_kind: 'session' },
			{ id: 'u-logged-out', last_active_at: '2026-12-08T17:34:27.273Z', last_activity_kind: 'login' },
			{ id: 'u-never', last_active_at: null, last_activity_kind: null }
		]);
	});
});
