import { readdirSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { memoryD1 } from '../../../test/memory-d1';
import { recordSecurityEvent } from './events';
import { latestScan, runSecurityScan, suspiciousCode, type AlertSender } from './scan';
import { findingText } from '#lib/security-findings.js';

const SITE = { id: 'site-1', name: 'La Galerie', user_id: 'owner' };
const context = { ip: '203.0.113.7', country: 'FR', userAgent: 'test', path: '/api/auth/sign-in/email' };
const t0 = new Date('2026-10-30T10:17:00.000Z');
const hours = (n: number) => new Date(t0.getTime() + n * 3_600_000);

function instanceDb() {
	const db = memoryD1(readdirSync('migrations').filter((file) => file.endsWith('.sql')).sort());
	db.raw.exec(`
		INSERT INTO user (id, email, twoFactorEnabled) VALUES ('owner', 'owner@galerie.fr', 1), ('editor', 'editor@galerie.fr', NULL);
		INSERT INTO sites (id, user_id, name, slug) VALUES ('site-1', 'owner', 'La Galerie', 'la-galerie');
		INSERT INTO pages (id, site_id, title, slug, status, published_content) VALUES ('p1', 'site-1', 'Accueil', 'accueil', 'published', '{"blocks":[]}');
		INSERT INTO media (id, site_id, filename, original_name, url, type, size) VALUES ('m1', 'site-1', 'a.webp', 'a.webp', '/r2/a.webp', 'image/webp', 10);
	`);
	return db;
}

async function scan(db: ReturnType<typeof instanceDb>, now: Date, sendAlert: AlertSender | null = null) {
	const results = await runSecurityScan({ content: db, auth: db, sites: [SITE], source: 'schedule', includeAnonymous: true, sendAlert, now });
	return results.get(SITE.id) ?? [];
}

describe('suspiciousCode', () => {
	it('repère le code et laisse passer le texte ordinaire', () => {
		expect(suspiciousCode('{"html":"<p>Bonjour</p><script>alert(1)</script>"}')).toBe('script');
		expect(suspiciousCode('{"href":"javascript:alert(1)"}')).toBe('javascript_url');
		expect(suspiciousCode('<img src=x onerror=alert(1)>')).toBe('event_handler');
		expect(suspiciousCode('<iframe src="https://evil.example"></iframe>')).toBe('iframe');
		expect(suspiciousCode('{"text":"Une exposition sur la photographie, one = deux"}')).toBeNull();
		expect(suspiciousCode(null)).toBeNull();
	});
});

describe('runSecurityScan', () => {
	it('premier passage : comptes sans 2FA signalés, aucun « nouveau » membre', async () => {
		const db = instanceDb();
		const findings = await scan(db, t0);
		expect(findings.map((finding) => finding.key)).toEqual([]);
		db.raw.exec(`INSERT INTO site_members (id, site_id, user_id, role) VALUES ('sm1', 'site-1', 'editor', 'editor')`);
		const next = await scan(db, hours(1));
		expect(next.map((finding) => finding.key).sort()).toEqual(['members-without-2fa', 'new-member:editor']);
		expect((await latestScan(db, SITE.id))?.snapshot.memberIds).toEqual(['owner', 'editor']);
	});

	it('signale code publié, fichier interdit, clé d’API nouvelle puis inutilisée', async () => {
		const db = instanceDb();
		await scan(db, t0);
		db.raw.exec(`
			UPDATE pages SET published_content = '{"html":"<script src=//x.example/a.js></script>"}' WHERE id = 'p1';
			INSERT INTO media (id, site_id, filename, original_name, url, type, size) VALUES ('m2', 'site-1', 'x.html', 'x.html', '/r2/x.html', 'text/html', 10);
			INSERT INTO api_keys (id, user_id, site_id, name, key_prefix, key_hash, created_at) VALUES ('k1', 'owner', 'site-1', 'Zapier', 'lf_', 'h1', '2026-06-01T00:00:00Z');
		`);
		const findings = await scan(db, hours(1));
		const byKey = new Map(findings.map((finding) => [finding.key, finding]));
		expect(byKey.get('content:p1')?.level).toBe('critical');
		expect(byKey.get('media-type:m2')?.level).toBe('critical');
		expect(byKey.get('new-api-key:k1')?.level).toBe('warning');
		expect(byKey.get('stale-api-key:k1')?.level).toBe('info');
		expect(byKey.has('media-type:m1')).toBe(false);
		const content = byKey.get('content:p1');
		expect(content && findingText(content).detail).toBe(
			'Page « Accueil » : balise <script>. Si personne de l’équipe ne l’a ajouté, retirez-le et changez les mots de passe.'
		);
		expect(content && findingText(content, 'de').title).toBe('Code in veröffentlichtem Inhalt gefunden');
	});

	it('garde lisibles les constats enregistrés avant la traduction', () => {
		expect(findingText({ key: 'k', level: 'warning', title: 'Ancien titre', detail: 'Ancien détail' }, 'en')).toEqual({
			title: 'Ancien titre',
			detail: 'Ancien détail'
		});
	});

	it('relit le journal : rafale d’échecs, 2FA désactivée, nouveau pays', async () => {
		const db = instanceDb();
		await recordSecurityEvent(db, { kind: 'login_success', context, userId: 'owner', email: 'owner@galerie.fr', now: hours(-48) });
		await scan(db, t0);
		for (let i = 0; i < 20; i += 1) {
			await recordSecurityEvent(db, { kind: 'login_failed', context: { ...context, country: 'KR' }, email: 'owner@galerie.fr', userId: 'owner', now: hours(0.5) });
		}
		await recordSecurityEvent(db, { kind: 'login_success', context: { ...context, country: 'SG' }, userId: 'owner', email: 'owner@galerie.fr', now: hours(0.6) });
		await recordSecurityEvent(db, { kind: 'twofa_disabled', context, userId: 'owner', email: 'owner@galerie.fr', now: hours(0.7) });
		const findings = await scan(db, hours(1));
		const keys = findings.map((finding) => finding.key);
		expect(keys).toContain('login-spike');
		expect(keys).toContain('new-country:owner:SG');
		expect(keys.some((key) => key.startsWith('twofa_disabled:'))).toBe(true);
		expect(keys).not.toContain('new-country:owner:FR');
		const spike = findings.find((finding) => finding.key === 'login-spike');
		expect(spike && findingText(spike, 'en').detail).toMatch(/^20 failures since the last check, from South Korea\./);
	});

	it('alerte le propriétaire une seule fois par jour et par constat', async () => {
		const db = instanceDb();
		const sendAlert = vi.fn<AlertSender>(async () => undefined);
		db.raw.exec(`UPDATE user SET locale = 'it' WHERE id = 'owner'`);
		await scan(db, t0, sendAlert);
		db.raw.exec(`INSERT INTO media (id, site_id, filename, original_name, url, type, size) VALUES ('m2', 'site-1', 'x.html', 'x.html', '/r2/x.html', 'text/html', 10)`);
		await scan(db, hours(1), sendAlert);
		await scan(db, hours(2), sendAlert);
		expect(sendAlert).toHaveBeenCalledTimes(1);
		expect(sendAlert.mock.calls[0][0]).toMatchObject({ to: 'owner@galerie.fr', locale: 'it', siteName: 'La Galerie' });
		expect(sendAlert.mock.calls[0][0].findings.map((finding) => finding.key)).toEqual(['media-type:m2']);
		await scan(db, hours(26), sendAlert);
		expect(sendAlert).toHaveBeenCalledTimes(2);
	});
});
