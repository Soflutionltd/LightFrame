import { describe, expect, it } from 'vitest';
import { socialLinks } from './social-links.js';

describe('socialLinks', () => {
	it('garde les adresses https de chaque réseau, dans l’ordre de la liste', () => {
		const links = socialLinks({ pinterest: 'https://www.pinterest.fr/exemple/', instagram: ' https://www.instagram.com/exemple/ ' });
		expect(links.map((link) => [link.id, link.url])).toEqual([
			['instagram', 'https://www.instagram.com/exemple/'],
			['pinterest', 'https://www.pinterest.fr/exemple/']
		]);
		expect(links[0].path.length).toBeGreaterThan(100);
	});

	it('refuse une adresse d’un autre site, non https ou invalide', () => {
		expect(
			socialLinks({
				instagram: 'https://instagram.com.exemple.fr/x',
				pinterest: 'http://www.pinterest.com/exemple/',
				facebook: 'javascript:alert(1)',
				youtube: 'pas une adresse'
			})
		).toEqual([]);
	});

	it('ignore un réglage absent', () => {
		expect(socialLinks(undefined)).toEqual([]);
	});
});
