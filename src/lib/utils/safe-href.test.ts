import { describe, expect, it } from 'vitest';
import { cssImageUrl, isExecutableUrl, renderableHref } from './safe-href.js';

describe('isExecutableUrl', () => {
	it('reconnaît les schémas qui exécutent du code, même déguisés', () => {
		expect(isExecutableUrl('javascript:alert(1)')).toBe(true);
		expect(isExecutableUrl('  JavaScript:alert(1)')).toBe(true);
		expect(isExecutableUrl('java\tscript:alert(1)')).toBe(true);
		expect(isExecutableUrl('java\nscript:alert(1)')).toBe(true);
		expect(isExecutableUrl('vbscript:msgbox(1)')).toBe(true);
		expect(isExecutableUrl('data:text/html,<script>alert(1)</script>')).toBe(true);
		expect(isExecutableUrl('data: text/html;base64,AAAA')).toBe(true);
	});

	it('laisse passer les adresses ordinaires et les textes', () => {
		for (const value of ['/contact', '#haut', 'contact.html', 'https://exemple.org', 'http://exemple.org', 'mailto:a@exemple.org', 'tel:+33100000000', 'data:image/png;base64,AAAA', 'JavaScript est un langage', '']) {
			expect(isExecutableUrl(value)).toBe(false);
		}
	});
});

describe('renderableHref', () => {
	it('neutralise un lien exécutable et garde les autres tels quels', () => {
		expect(renderableHref('javascript:alert(1)')).toBe('#');
		expect(renderableHref('/contact')).toBe('/contact');
		expect(renderableHref('contact.html')).toBe('contact.html');
		expect(renderableHref(undefined)).toBe('#');
		expect(renderableHref('')).toBe('#');
	});
});

describe('cssImageUrl', () => {
	it('rend une valeur url() entre guillemets pour une adresse d’image admise', () => {
		expect(cssImageUrl('/r2/site/photo.jpg')).toBe('url("/r2/site/photo.jpg")');
		expect(cssImageUrl('https://exemple.org/a b.jpg')).toBe('url("https://exemple.org/a%20b.jpg")');
		expect(cssImageUrl('https://exemple.org/photo(1).jpg')).toBe('url("https://exemple.org/photo%281%29.jpg")');
	});

	it('refuse ce qui sortirait de la valeur pour ajouter du style', () => {
		for (const value of ['x); position:fixed; inset:0; (', '/a.jpg"); color:red; ("', '/a.jpg; position: fixed', 'javascript:alert(1)', '//ailleurs.example/a.jpg', '', null, undefined]) {
			expect(cssImageUrl(value)).toBeNull();
		}
	});
});
