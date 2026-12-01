import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { memoryD1 } from '../../test/memory-d1';
import { parseSmtp, readSmtp, removeSmtp, saveSmtp } from './smtp';

const SECRET = 'x'.repeat(40);
const form = { host: 'SMTP.Exemple.fr', port: '587', security: 'starttls', username: 'site@exemple.fr', password: 'motdepasse', fromEmail: 'NoReply@Exemple.fr', fromName: 'Galerie "Nord"\n' };

describe('réglage SMTP', () => {
	it('valide et nettoie le formulaire', () => {
		expect(parseSmtp(form)).toEqual({
			settings: { host: 'smtp.exemple.fr', port: 587, security: 'starttls', username: 'site@exemple.fr', fromEmail: 'noreply@exemple.fr', fromName: 'Galerie Nord' },
			password: 'motdepasse'
		});
		expect(parseSmtp({ ...form, port: '25' })).toEqual({ error: 'port25' });
		expect(parseSmtp({ ...form, host: 'pas un hôte' })).toEqual({ error: 'host' });
		expect(parseSmtp({ ...form, security: 'ssl' })).toEqual({ error: 'security' });
		expect(parseSmtp({ ...form, fromEmail: 'faux' })).toEqual({ error: 'from' });
	});

	it('garde le mot de passe chiffré, jamais renvoyé, et le conserve si le champ reste vide', async () => {
		const db = memoryD1(readdirSync('migrations').filter((file) => file.endsWith('.sql')).sort());
		const parsed = parseSmtp(form);
		if ('error' in parsed) throw new Error('attendu');
		await saveSmtp(db, parsed.settings, parsed.password, SECRET);
		const stored = db.raw.prepare("SELECT value FROM instance_settings WHERE key = 'smtp_password'").get() as { value: string };
		expect(stored.value).not.toContain('motdepasse');
		const view = await readSmtp(db);
		expect(view).toMatchObject({ host: 'smtp.exemple.fr', hasPassword: true });
		expect(JSON.stringify(view)).not.toContain('motdepasse');
		await saveSmtp(db, { ...parsed.settings, port: 465, security: 'tls' }, '', SECRET);
		expect((db.raw.prepare("SELECT value FROM instance_settings WHERE key = 'smtp_password'").get() as { value: string }).value).toBe(stored.value);
		await removeSmtp(db);
		expect(await readSmtp(db)).toBeNull();
	});
});
