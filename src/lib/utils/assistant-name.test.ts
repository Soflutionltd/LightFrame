import { describe, expect, it } from 'vitest';
import { assistantDisplayName } from './assistant-name';

describe('nom affiché d’un assistant', () => {
	it('retire le nom de connexion ajouté entre parenthèses', () => {
		expect(assistantDisplayName('Claude Code (mon-site)')).toBe('Claude Code');
		expect(assistantDisplayName('  Assistant (essai)  ')).toBe('Assistant');
	});

	it('garde un nom sans parenthèses, ou fait seulement de parenthèses', () => {
		expect(assistantDisplayName('Claude')).toBe('Claude');
		expect(assistantDisplayName('Outil (bêta) pour sites')).toBe('Outil (bêta) pour sites');
		expect(assistantDisplayName('(sans nom)')).toBe('(sans nom)');
	});

	it('rend null quand l’assistant ne s’est pas nommé', () => {
		expect(assistantDisplayName(null)).toBeNull();
		expect(assistantDisplayName('   ')).toBeNull();
	});
});
