/**
 * LIGHTFRAME — Fichiers des polices des sites publiés, hébergés avec le site.
 *
 * Les polices viennent des paquets Fontsource (licence OFL) et sont servies depuis le domaine
 * du site, comme ses autres fichiers : aucun serveur tiers n'est contacté, donc ni connexion
 * supplémentaire avant l'affichage du texte, ni adresse IP transmise à un tiers.
 * Polices variables quand elles existent : un seul fichier couvre toutes les graisses.
 *
 * Chaque police est déclarée par alphabet (latin, cyrillique, grec, vietnamien) : le navigateur
 * ne télécharge que les fichiers des alphabets présents dans la page.
 */
import { primaryFamily, selectedFontKeys, type FontKey } from '#lib/utils/fonts.js';
import type { InstalledFont } from '#lib/types/index.js';

/** Adresse de chaque fichier de police, par chemin dans son paquet. */
const FILES = import.meta.glob<string>(
	[
		'/node_modules/@fontsource-variable/inter/files/inter-*-wght-normal.woff2',
		'/node_modules/@fontsource-variable/inter-tight/files/inter-tight-*-wght-normal.woff2',
		'/node_modules/@fontsource-variable/geist/files/geist-*-wght-normal.woff2',
		'/node_modules/@fontsource/instrument-serif/files/instrument-serif-*-400-{normal,italic}.woff2',
		'/node_modules/@fontsource-variable/playfair-display/files/playfair-display-*-wght-{normal,italic}.woff2'
	],
	{ eager: true, query: '?url', import: 'default' }
);

/** Plages Unicode des alphabets de Fontsource (les mêmes que Google Fonts), du plus rare au plus courant. */
const UNICODE_RANGES: Record<string, string> = {
	'cyrillic-ext': 'U+0460-052F,U+1C80-1C8A,U+20B4,U+2DE0-2DFF,U+A640-A69F,U+FE2E-FE2F',
	cyrillic: 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116',
	'greek-ext': 'U+1F00-1FFF',
	greek: 'U+0370-0377,U+037A-037F,U+0384-038A,U+038C,U+038E-03A1,U+03A3-03FF',
	vietnamese:
		'U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB',
	'latin-ext':
		'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF',
	latin:
		'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'
};
const SUBSETS = Object.keys(UNICODE_RANGES);

interface SiteFont {
	/** Nom utilisé dans les piles CSS de « Styles globaux ». */
	family: string;
	/** Graisse fixe (`400`) ou étendue d'une police variable (`100 900`). */
	weight: string;
	variable: boolean;
	/** Début du nom des fichiers dans le paquet (`inter`, `playfair-display`). */
	file: string;
	styles: Array<'normal' | 'italic'>;
}

const SITE_FONTS: Record<FontKey, SiteFont> = {
	inter: { family: 'Inter', weight: '100 900', variable: true, file: 'inter', styles: ['normal'] },
	'inter-tight': { family: 'Inter Tight', weight: '100 900', variable: true, file: 'inter-tight', styles: ['normal'] },
	geist: { family: 'Geist', weight: '100 900', variable: true, file: 'geist', styles: ['normal'] },
	'instrument-serif': {
		family: 'Instrument Serif',
		weight: '400',
		variable: false,
		file: 'instrument-serif',
		styles: ['normal', 'italic']
	},
	'playfair-display': {
		family: 'Playfair Display',
		weight: '400 900',
		variable: true,
		file: 'playfair-display',
		styles: ['normal', 'italic']
	}
};

/** Adresse du fichier d'une police pour un alphabet et un style, ou undefined si le paquet ne l'a pas. */
function fileUrl(font: SiteFont, subset: string, style: string): string | undefined {
	const name = `/${font.file}-${subset}-${font.variable ? 'wght' : font.weight}-${style}.woff2`;
	const path = Object.keys(FILES).find((candidate) => candidate.endsWith(name));
	return path ? FILES[path] : undefined;
}

export interface SiteFontFaces {
	/** Règles `@font-face` à intégrer à la page ; vide si les polices choisies sont toutes système. */
	css: string;
	/** Fichiers à précharger : l'alphabet latin droit de chaque police, lu dès le premier texte. */
	preload: string[];
}

/**
 * Valeurs d'une police installée reprises telles quelles dans la feuille de style : elles viennent
 * des styles enregistrés, donc chacune est contrôlée pour ne pas pouvoir sortir de la règle.
 */
const SAFE_FAMILY = /^[\p{L}\p{N} ._-]{1,80}$/u;
const SAFE_URL = /^\/r2\/[A-Za-z0-9._/-]+\.woff2$/;
const SAFE_RANGE = /^[U+0-9A-Fa-f, -]{1,2000}$/;
const SAFE_WEIGHT = /^\d{1,3}( \d{1,3})?$/;

/** Règles `@font-face` des polices de la bibliothèque utilisées par les titres ou le texte. */
function installedFontFaces(
	fonts: { heading?: string; body?: string },
	installed: InstalledFont[],
	rules: string[],
	preload: string[]
): void {
	const wanted = new Set([fonts.heading, fonts.body].filter((stack): stack is string => Boolean(stack)).map(primaryFamily));
	for (const font of installed) {
		if (!SAFE_FAMILY.test(font.family) || !wanted.has(font.family.toLowerCase())) continue;
		const format = font.variable ? 'woff2-variations' : 'woff2';
		for (const file of font.files) {
			if (!SAFE_URL.test(file.url) || !SAFE_RANGE.test(file.unicodeRange) || !SAFE_WEIGHT.test(file.weight)) continue;
			const style = file.style === 'italic' ? 'italic' : 'normal';
			rules.push(
				`@font-face{font-family:'${font.family}';font-style:${style};font-display:swap;font-weight:${file.weight};src:url(${file.url}) format('${format}');unicode-range:${file.unicodeRange}}`
			);
			// Une police variable se précharge d'un seul fichier ; une police fixe, par son 400 (texte courant).
			const main = font.variable || file.weight === '400';
			if (main && file.subset === 'latin' && style === 'normal') preload.push(file.url);
		}
	}
}

/** Polices choisies dans « Styles globaux », prêtes à être intégrées à la page. */
export function siteFontFaces(
	fonts: { heading?: string; body?: string } | undefined,
	installed: InstalledFont[] = []
): SiteFontFaces {
	const rules: string[] = [];
	const preload: string[] = [];
	if (fonts && installed.length) installedFontFaces(fonts, installed, rules, preload);
	for (const key of selectedFontKeys(fonts)) {
		const font = SITE_FONTS[key];
		const format = font.variable ? 'woff2-variations' : 'woff2';
		for (const style of font.styles) {
			for (const subset of SUBSETS) {
				const url = fileUrl(font, subset, style);
				if (!url) continue;
				rules.push(
					`@font-face{font-family:'${font.family}';font-style:${style};font-display:swap;font-weight:${font.weight};src:url(${url}) format('${format}');unicode-range:${UNICODE_RANGES[subset]}}`
				);
				if (subset === 'latin' && style === 'normal') preload.push(url);
			}
		}
	}
	return { css: rules.join(''), preload };
}
