import { describe, expect, it } from 'vitest';
import { SITE_THEMES, activeSiteThemeId, applySiteTheme, siteTheme } from './site-themes.js';
import { FONT_OPTIONS } from './utils/fonts.js';

const galerie = siteTheme('galerie');

describe('thèmes de site', () => {
	it('chaque police de thème existe dans la liste de la page Styles', () => {
		const known = new Set(FONT_OPTIONS.map((option) => option.value));
		for (const theme of SITE_THEMES) {
			expect(known.has(theme.fonts.heading), `${theme.id} titres`).toBe(true);
			expect(known.has(theme.fonts.body), `${theme.id} texte`).toBe(true);
		}
	});

	it('appliquer un thème remplace couleurs, polices et arrondi, et garde le reste', () => {
		const styles = applySiteTheme(
			{ colors: { primary: '#ff0000', secondary: '#00ff00' }, motion: 'reveal', spacing: { section: '96px' } },
			galerie
		);
		expect(styles.colors).toEqual(galerie.colors);
		expect(styles.fonts).toEqual(galerie.fonts);
		expect(styles.borderRadius).toBe('2px');
		expect(styles.motion).toBe('reveal');
		expect(styles.spacing).toEqual({ section: '96px' });
	});

	it('reconnaît le thème actif, sans tenir compte de la casse des couleurs', () => {
		const styles = applySiteTheme({}, galerie);
		expect(activeSiteThemeId(styles)).toBe('galerie');
		expect(activeSiteThemeId({ ...styles, colors: { ...styles.colors, accent: '#B45309' } })).toBe('galerie');
	});

	it('des styles retouchés ou vides ne correspondent à aucun thème', () => {
		const styles = applySiteTheme({}, galerie);
		expect(activeSiteThemeId({ ...styles, colors: { ...styles.colors, accent: '#123456' } })).toBeNull();
		expect(activeSiteThemeId({})).toBeNull();
	});
});
