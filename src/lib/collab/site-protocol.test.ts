import { describe, expect, it } from 'vitest';
import { findMentions, visibleAssistants } from './site-presence.svelte';
import { ASSISTANT_VISIBLE_MS, isJoinablePath, normalizeBody, sharedPath, type AssistantPresence } from './site-protocol';

describe('présence : règles partagées', () => {
	it('ne laisse rejoindre qu’un écran de ce site (administration, écran relié ou page publique)', () => {
		for (const path of [
			'/app/sites/villart',
			'/app/sites/villart/editor?page=accueil',
			'/admin',
			'/admin/pages',
			'/admin/catalogue',
			'/',
			'/blog/article',
			'/questionnaire'
		]) {
			expect(isJoinablePath(path, 'villart')).toBe(true);
		}
		for (const path of [
			'',
			'app',
			'//ailleurs.example',
			'https://ailleurs.example',
			'/a\\b',
			'/a b',
			`/app/sites/villart/${'x'.repeat(300)}`,
			'/logout',
			'/login',
			'/api/auth/sign-out',
			'/app/sites/atelier/pages',
			'/app/sites/villartbis',
			'/app/sites/villart/../atelier',
			'/app/sites/villart/%2e%2e/atelier',
			'/admin/login',
			'/admin/verify?next=1',
			'/app/sites/villart#ancre'
		]) {
			expect(isJoinablePath(path, 'villart')).toBe(false);
		}
	});

	it('ne montre aux autres que les paramètres qui disent l’écran', () => {
		expect(sharedPath(new URL('https://cms.example/app/sites/villart/editor?page=accueil&token=secret&q=prix'))).toBe(
			'/app/sites/villart/editor?page=accueil'
		);
		expect(sharedPath(new URL('https://cms.example/app/sites/villart/pages?q=prix'))).toBe('/app/sites/villart/pages');
	});

	it('replie les espaces d’un message', () => {
		expect(normalizeBody('  un\n\n  mot  ')).toBe('un mot');
	});

	it('trouve les membres mentionnés, sans soi-même ni doublon', () => {
		const members = [
			{ userId: 'ana', name: 'Ana Martin' },
			{ userId: 'noah', name: 'Noah' },
			{ userId: 'moi', name: 'Moi' }
		];
		expect(findMentions('@noah tu relis ? @Ana Martin aussi, @Noah, @Moi', members, 'moi')).toEqual(['ana', 'noah']);
		expect(findMentions('pas de mention', members, 'moi')).toEqual([]);
	});

	it('n’affiche un assistant que deux minutes après sa dernière action', () => {
		const at = Date.parse('2026-12-04T10:00:00.000Z');
		const assistant = { at: new Date(at).toISOString() } as AssistantPresence;
		expect(visibleAssistants([assistant], at + ASSISTANT_VISIBLE_MS - 1)).toHaveLength(1);
		expect(visibleAssistants([assistant], at + ASSISTANT_VISIBLE_MS)).toHaveLength(0);
	});
});
