import { describe, expect, it } from 'vitest';
import { siteFontFaces } from './site-fonts';
import type { InstalledFont } from '#lib/types/index.js';

const darker: InstalledFont = {
	id: 'darker-grotesque',
	family: 'Darker Grotesque',
	category: 'sans-serif',
	variable: true,
	version: 'v10',
	files: [
		{ subset: 'latin', style: 'normal', weight: '300 900', unicodeRange: 'U+0000-00FF', url: '/r2/site/fonts/darker-grotesque/v10/latin-wght-normal.woff2' },
		{ subset: 'latin-ext', style: 'normal', weight: '300 900', unicodeRange: 'U+0100-02BA', url: '/r2/site/fonts/darker-grotesque/v10/latin-ext-wght-normal.woff2' }
	]
};

describe('siteFontFaces avec les polices installées', () => {
	it('déclare une police installée choisie pour les titres et précharge son fichier latin', () => {
		const faces = siteFontFaces({ heading: "'Darker Grotesque', system-ui, sans-serif", body: 'system-ui, sans-serif' }, [darker]);
		expect(faces.css).toContain("font-family:'Darker Grotesque'");
		expect(faces.css).toContain("format('woff2-variations')");
		expect(faces.css).toContain('font-weight:300 900');
		expect(faces.preload).toEqual(['/r2/site/fonts/darker-grotesque/v10/latin-wght-normal.woff2']);
	});

	it('ne déclare pas une police installée que le site n’utilise pas', () => {
		expect(siteFontFaces({ heading: 'Georgia, serif' }, [darker]).css).toBe('');
	});

	it('ignore une valeur qui pourrait sortir de la feuille de style', () => {
		const tampered: InstalledFont = {
			...darker,
			files: [{ ...darker.files[0], url: '/r2/x.woff2)}</style><script>alert(1)</script>' }]
		};
		const evilFamily: InstalledFont = { ...darker, family: "x'}</style><script>" };
		expect(siteFontFaces({ heading: "'Darker Grotesque', sans-serif" }, [tampered]).css).toBe('');
		expect(siteFontFaces({ heading: "'x'}</style><script>', sans-serif" }, [evilFamily]).css).toBe('');
	});
});
