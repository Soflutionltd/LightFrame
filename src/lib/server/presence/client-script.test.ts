import { describe, expect, it } from 'vitest';
import { isJoinablePath, needsFullNavigation } from '#lib/collab/site-protocol.js';
import { presenceClientScript } from './client-script';

describe('presenceClientScript et chemins de présence', () => {
	it('produit un script autonome syntaxiquement valide qui consulte /api/linked/session', () => {
		const script = presenceClientScript();
		expect(script).toContain('/api/linked/session');
		expect(script).toContain('data-lf-admin');
		expect(script).toContain('data-dock');
		// Vérifie que le JavaScript généré se parse sans erreur de syntaxe.
		expect(() => new Function(script)).not.toThrow();
	});

	it('distingue les écrans admin LightFrame des écrans reliés et pages publiques', () => {
		const linked = ['/admin/catalogue', '/admin/publications'];
		expect(isJoinablePath('/admin/catalogue', 'site-1')).toBe(true);
		expect(isJoinablePath('/admin/catalogue/nouveau', 'site-1')).toBe(true);
		expect(isJoinablePath('/', 'site-1')).toBe(true);
		expect(isJoinablePath('/questionnaire', 'site-1')).toBe(true);
		expect(isJoinablePath('/api/auth/sign-out', 'site-1')).toBe(false);
		expect(isJoinablePath('/admin/verify', 'site-1')).toBe(false);

		expect(needsFullNavigation('/admin/pages', 'site-1', linked)).toBe(false);
		expect(needsFullNavigation('/app/sites/site-1/users', 'site-1', linked)).toBe(false);
		expect(needsFullNavigation('/admin/catalogue', 'site-1', linked)).toBe(true);
		expect(needsFullNavigation('/admin/catalogue/42', 'site-1', linked)).toBe(true);
		expect(needsFullNavigation('/admin/publications', 'site-1', linked)).toBe(true);
		expect(needsFullNavigation('/', 'site-1', linked)).toBe(true);
		expect(needsFullNavigation('/blog/mon-article', 'site-1', linked)).toBe(true);
	});
});
