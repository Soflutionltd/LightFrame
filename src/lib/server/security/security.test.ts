import { beforeEach, describe, expect, it } from 'vitest';
import { memoryD1 } from '../../../test/memory-d1';
import {
	countSecurityEvents,
	isLoginLocked,
	listSecurityEvents,
	LOCK_FAILURES,
	purgeSecurityData,
	recordSecurityEvent,
	requestContext,
	type RequestContext
} from './events';
import { classifyProbe, flushProbes, noteProbe, probeSummary, resetProbeBuffer } from './probes';

const context: RequestContext = { ip: '203.0.113.7', country: 'FR', userAgent: 'test', path: '/admin/login' };
const now = new Date('2026-10-30T12:00:00.000Z');

function securityDb() {
	return memoryD1(['0015_security.sql']);
}

describe('requestContext', () => {
	it('lit l’IP Cloudflare et le pays, ignore le pays inconnu', () => {
		const request = new Request('https://example.com/a', {
			headers: { 'cf-connecting-ip': '198.51.100.2', 'x-forwarded-for': '1.1.1.1', 'user-agent': 'x'.repeat(400) }
		});
		const ctx = requestContext({ request, url: new URL(request.url), platform: { cf: { country: 'XX' } } });
		expect(ctx.ip).toBe('198.51.100.2');
		expect(ctx.country).toBeNull();
		expect(ctx.userAgent).toHaveLength(300);
		expect(requestContext({ request, url: new URL(request.url), platform: { cf: { country: 'BE' } } }).country).toBe('BE');
	});
});

describe('journal de sécurité', () => {
	it('enregistre avec la gravité du type et normalise l’adresse e-mail', async () => {
		const db = securityDb();
		await recordSecurityEvent(db, { kind: 'twofa_disabled', context, userId: 'u1', email: ' Antoine@Example.com ', now });
		const events = await listSecurityEvents(
			db,
			{ siteId: 's1', userIds: ['u1'], includeAnonymous: false },
			{ since: '2026-01-01', limit: 10 }
		);
		expect(events).toHaveLength(1);
		expect(events[0]).toMatchObject({ kind: 'twofa_disabled', severity: 'critical', email: 'antoine@example.com', country: 'FR' });
	});

	it('cloisonne par site : comptes d’autres clients et tentatives anonymes exclues hors instance mono-site', async () => {
		const db = securityDb();
		await recordSecurityEvent(db, { kind: 'login_success', context, userId: 'member', now });
		await recordSecurityEvent(db, { kind: 'login_success', context, userId: 'stranger', now });
		await recordSecurityEvent(db, { kind: 'login_failed', context, email: 'unknown@example.com', now });
		await recordSecurityEvent(db, { kind: 'upload_refused', context, siteId: 's1', userId: 'member', now });
		await recordSecurityEvent(db, { kind: 'upload_refused', context, siteId: 's2', userId: 'member', now });
		const range = { since: '2026-01-01', limit: 50 };
		const saas = await listSecurityEvents(db, { siteId: 's1', userIds: ['member'], includeAnonymous: false }, range);
		expect(saas.map((event) => event.kind).sort()).toEqual(['login_success', 'upload_refused']);
		const mono = await listSecurityEvents(db, { siteId: 's1', userIds: ['member'], includeAnonymous: true }, range);
		expect(mono).toHaveLength(3);
		const counts = await countSecurityEvents(
			db,
			{ siteId: 's1', userIds: ['member'], includeAnonymous: true },
			['login_failed', 'upload_refused'],
			'2026-01-01'
		);
		expect(counts).toEqual({ login_failed: 1, upload_refused: 1 });
	});

	it('bloque une adresse e-mail après trop d’échecs récents, puis la libère', async () => {
		const db = securityDb();
		for (let i = 0; i < LOCK_FAILURES - 1; i += 1) {
			await recordSecurityEvent(db, { kind: 'login_failed', context: { ...context, ip: `10.0.0.${i}` }, email: 'a@b.fr', now });
		}
		expect(await isLoginLocked(db, 'A@B.fr', now)).toBe(false);
		await recordSecurityEvent(db, { kind: 'twofa_failed', context, email: 'a@b.fr', now });
		expect(await isLoginLocked(db, 'a@b.fr', now)).toBe(true);
		expect(await isLoginLocked(db, 'a@b.fr', new Date(now.getTime() + 16 * 60_000))).toBe(false);
		expect(await isLoginLocked(db, 'autre@b.fr', now)).toBe(false);
	});

	it('purge ce qui a plus de 6 mois', async () => {
		const db = securityDb();
		await recordSecurityEvent(db, { kind: 'login_success', context, now: new Date('2026-03-01T00:00:00Z') });
		await recordSecurityEvent(db, { kind: 'login_success', context, now });
		db.raw.exec(`INSERT INTO security_probes (day, path, category, hits, last_seen) VALUES ('2026-03-01', '/old.php', 'php', 1, '2026-03-01')`);
		db.raw.exec(`INSERT INTO security_scans (id, site_id, source, created_at) VALUES ('old', 's1', 'schedule', '2026-03-01T00:00:00Z')`);
		await purgeSecurityData(db, now);
		expect(db.raw.prepare('SELECT COUNT(*) AS n FROM security_events').get()).toEqual({ n: 1 });
		expect(db.raw.prepare('SELECT COUNT(*) AS n FROM security_probes').get()).toEqual({ n: 0 });
		expect(db.raw.prepare('SELECT COUNT(*) AS n FROM security_scans').get()).toEqual({ n: 0 });
	});
});

describe('sondes des robots', () => {
	beforeEach(() => resetProbeBuffer());

	it('reconnaît les sondes et laisse passer les vraies adresses', () => {
		expect(classifyProbe('/wp-login.php')).toBe('wordpress');
		expect(classifyProbe('/blog/wp-admin/setup-config.php')).toBe('wordpress');
		expect(classifyProbe('/xmlrpc.php')).toBe('wordpress');
		expect(classifyProbe('/wp-content/plugins/revslider/x.js')).toBe('wordpress');
		expect(classifyProbe('/wp-load.php')).toBe('wordpress');
		expect(classifyProbe('//wp-content/plugins/fix/up.php')).toBe('wordpress');
		expect(classifyProbe('/wp-json/batch/v1')).toBe('wordpress');
		expect(classifyProbe('/@fs/.env')).toBe('secrets');
		expect(classifyProbe('/index.php')).toBe('php');
		expect(classifyProbe('/.env')).toBe('secrets');
		expect(classifyProbe('/.git/config')).toBe('secrets');
		expect(classifyProbe('/backup.sql')).toBe('secrets');
		expect(classifyProbe('/phpmyadmin/')).toBe('php');
		expect(classifyProbe('/shell.php')).toBe('php');
		expect(classifyProbe('/cgi-bin/luci')).toBe('scanner');
		expect(classifyProbe('/wp-content/uploads/2021/05/tableau.jpg')).toBeNull();
		expect(classifyProbe('/')).toBeNull();
		expect(classifyProbe('/admin/login')).toBeNull();
		expect(classifyProbe('/oeuvres/le-phare')).toBeNull();
		expect(classifyProbe('/.well-known/security.txt')).toBeNull();
		expect(classifyProbe('/r2/abc.webp')).toBeNull();
	});

	it('regroupe les sondes en mémoire et cumule les compteurs en base', async () => {
		const db = securityDb();
		const first = noteProbe(db, 'php', { ...context, path: '/shell.php' }, now);
		expect(first).not.toBeNull();
		await first;
		for (let i = 0; i < 5; i += 1) {
			expect(noteProbe(db, 'php', { ...context, path: '/shell.php', country: 'CN' }, new Date(now.getTime() + 1000))).toBeNull();
		}
		await noteProbe(db, 'secrets', { ...context, path: '/.env' }, new Date(now.getTime() + 11_000));
		await flushProbes(db);
		const summary = await probeSummary(db, '2026-10-01');
		expect(summary.total).toBe(7);
		expect(summary.topPaths[0]).toMatchObject({ path: '/shell.php', hits: 6, category: 'php', lastCountry: 'CN' });
		expect(summary.byCategory).toEqual([
			{ category: 'php', hits: 6 },
			{ category: 'secrets', hits: 1 }
		]);
	});
});
