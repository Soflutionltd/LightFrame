import { describe, expect, it } from 'vitest';
import { siteCssVars } from './site-css-vars.js';

describe('siteCssVars', () => {
	it('garde les variables --lf-* aux valeurs sûres', () => {
		expect(siteCssVars({ '--lf-footer-bg': ' #512681 ', '--lf-card-radius': '24px', '--lf-post-hero-ratio': '4 / 3' })).toEqual([
			['--lf-footer-bg', '#512681'],
			['--lf-card-radius', '24px'],
			['--lf-post-hero-ratio', '4 / 3']
		]);
	});

	it('refuse les autres noms', () => {
		expect(siteCssVars({ '--site-text': 'red', color: 'red', '--lf-': 'red', '--LF-x': 'red' })).toEqual([]);
	});

	it('refuse ce qui sort de la déclaration ou charge une ressource', () => {
		expect(
			siteCssVars({
				'--lf-a': 'red; background: blue',
				'--lf-b': 'url(https://exemple.fr/x.png)',
				'--lf-c': '</style>',
				'--lf-d': 'var(--secret)',
				'--lf-h': 'red /*',
				'--lf-e': '',
				'--lf-f': 'x'.repeat(201),
				'--lf-g': 12
			})
		).toEqual([]);
	});

	it('ignore une entrée qui n’est pas un objet', () => {
		expect(siteCssVars(null)).toEqual([]);
		expect(siteCssVars(['--lf-a'])).toEqual([]);
		expect(siteCssVars('--lf-a: red')).toEqual([]);
	});
});
