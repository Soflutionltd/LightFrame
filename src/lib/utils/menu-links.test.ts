import { describe, expect, it } from 'vitest';
import { firstRefusedMenuUrl, menuUrls } from './menu-links.js';

describe('firstRefusedMenuUrl', () => {
	it('admet pages du site, ancres, adresses web, courriel et téléphone', () => {
		expect(firstRefusedMenuUrl([{ url: '/' }, { url: '/contact' }, { url: '#haut' }, { url: 'https://exemple.org' }, { url: 'http://exemple.org' }, { url: 'mailto:a@exemple.org' }, { url: 'tel:+33100000000' }])).toBeNull();
	});

	it('refuse ce qui exécute du code ou mène ailleurs sous l’apparence d’un chemin', () => {
		for (const url of ['javascript:alert(1)', 'data:text/html,x', '//ailleurs.example', '/\\ailleurs.example', 'contact', '']) {
			expect(firstRefusedMenuUrl([{ url }])).toBe(url);
		}
	});

	it('contrôle aussi les sous-menus', () => {
		expect(firstRefusedMenuUrl([{ url: '/a', children: [{ url: '/b' }, { url: 'javascript:alert(1)' }] }])).toBe('javascript:alert(1)');
	});
});

describe('menu déjà enregistré', () => {
	const stored = new Set(menuUrls([{ url: 'contact.html', children: [{ url: 'javascript:alert(1)' }] }]));

	it('garde modifiable un menu qui contient une ancienne adresse relative', () => {
		expect(firstRefusedMenuUrl([{ url: 'contact.html' }, { url: '/nouveau' }], stored)).toBeNull();
	});

	it('refuse quand même une adresse nouvelle non admise, et tout ce qui exécute du code', () => {
		expect(firstRefusedMenuUrl([{ url: 'contact.html' }, { url: 'autre.html' }], stored)).toBe('autre.html');
		expect(firstRefusedMenuUrl([{ url: 'javascript:alert(1)' }], stored)).toBe('javascript:alert(1)');
	});

	it('admet un titre de colonne sans adresse', () => {
		expect(firstRefusedMenuUrl([{ url: '', children: [{ url: '/a' }] }])).toBeNull();
		expect(firstRefusedMenuUrl([{ url: '' }])).toBe('');
	});
});
