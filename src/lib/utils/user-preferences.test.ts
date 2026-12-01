import { describe, expect, it } from 'vitest';
import { orderSections, parseSidebar, visibleSections } from './user-preferences';

const sections = ['dashboard', 'posts', 'comments', 'media', 'settings'].map((id) => ({ id }));

describe('menu personnalisé', () => {
	it('lit des préférences non fiables sans jamais masquer le tableau de bord', () => {
		expect(parseSidebar({ order: ['posts', 'posts', 42, 'MAL'], hidden: ['dashboard', 'media'] })).toEqual({ order: ['posts'], hidden: ['media'] });
		expect(parseSidebar('nimporte quoi')).toEqual({ order: [], hidden: [] });
	});

	it('range selon l’ordre choisi, les rubriques nouvelles à la suite', () => {
		expect(orderSections(sections, { order: ['media', 'dashboard'], hidden: [] }).map((s) => s.id)).toEqual(['media', 'dashboard', 'posts', 'comments', 'settings']);
	});

	it('retire les rubriques masquées de l’affichage', () => {
		expect(visibleSections(sections, { order: [], hidden: ['comments', 'dashboard'] }).map((s) => s.id)).toEqual(['dashboard', 'posts', 'media', 'settings']);
	});
});
