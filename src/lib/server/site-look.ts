/**
 * LIGHTFRAME — Allure d'un site public à reprendre : ses couleurs, ses polices, ses arrondis.
 *
 * Les feuilles de style du site sont lues telles qu'elles sont servies, sans navigateur : ce qui
 * est rendu est ce que les règles disent du corps de page, des titres, des liens et des boutons,
 * plus les couleurs qui reviennent le plus. C'est une proposition à relire, pas une mesure : une
 * règle écrasée plus loin par une autre peut donner une couleur qui ne se voit pas à l'écran.
 */
import { Parser } from 'htmlparser2';

export interface SiteLook {
	colors: { background?: string; text?: string; heading?: string; link?: string; accent?: string };
	/** Couleurs les plus citées par les feuilles de style, de la plus fréquente à la moins fréquente. */
	palette: string[];
	fonts: { body?: FontSeen; heading?: FontSeen };
	/** Arrondi des boutons, s'il est donné en longueur. */
	borderRadius?: string;
}

export interface FontSeen {
	family: string;
	kind: 'serif' | 'sans-serif' | 'monospace' | 'unknown';
}

export interface PageStyleSources {
	/** Contenu des balises `<style>` de la page. */
	inline: string;
	/** Adresses des feuilles de style liées, dans l'ordre de la page. */
	stylesheets: string[];
	themeColor: string;
}

const MAX_CSS_CHARS = 1_500_000;
const MAX_RULES = 20_000;
const MAX_PALETTE = 8;
/**
 * Bornes de lecture. Une feuille de style vient d'un site tiers, peut-être fabriquée pour nuire :
 * tout ce qui dépasse ces longueurs n'est pas une règle de thème et n'est pas lu.
 */
const MAX_SELECTOR = 200;
const MAX_VALUE = 2000;
const MAX_VARIABLE = 500;
const MAX_VARIABLES = 5000;
const MAX_RESOLVED = 4000;
const MAX_COLOR = 200;
const MAX_FONT_STACK = 400;
/** Blocs lus comme s'ils s'appliquaient ; l'impression et le thème sombre n'en font pas partie. */
const SKIPPED_CONDITION = /\bprint\b|prefers-color-scheme\s*:\s*dark/i;
/**
 * Un nom de police : quatre mots au plus, faits de lettres, de chiffres, de points et de tirets.
 * Assez pour « IBM Plex Sans Condensed », trop court pour une phrase d'instruction.
 */
const FONT_NAME = /^[\p{L}\p{N}.-]{1,24}(?: [\p{L}\p{N}.-]{1,24}){0,3}$/u;

const withoutImportant = (value: string) => {
	const trimmed = value.trim();
	return trimmed.toLowerCase().endsWith('!important') ? trimmed.slice(0, -10).trimEnd() : trimmed;
};
const NAMED: Record<string, string> = { white: '#ffffff', black: '#000000', red: '#ff0000', blue: '#0000ff', green: '#008000', gray: '#808080', grey: '#808080', silver: '#c0c0c0', navy: '#000080', orange: '#ffa500', yellow: '#ffff00', purple: '#800080' };
const GENERIC_FONTS = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-sans-serif', 'ui-serif', 'ui-monospace', 'inherit', 'initial', 'unset', 'revert', '-apple-system', 'blinkmacsystemfont']);

const hex2 = (value: number) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0');

function hslToHex(hue: number, saturation: number, lightness: number): string {
	const s = saturation / 100;
	const l = lightness / 100;
	const chroma = s * Math.min(l, 1 - l);
	const channel = (n: number) => {
		const k = (n + hue / 30) % 12;
		return (l - chroma * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255;
	};
	return `#${hex2(channel(0))}${hex2(channel(8))}${hex2(channel(4))}`;
}

/** Couleur opaque en `#rrggbb`, ou '' pour ce qui n'en est pas une (transparent, dégradé, mot-clé). */
export function normalizeColor(raw: string): string {
	if (raw.length > MAX_COLOR) return '';
	const value = withoutImportant(raw).toLowerCase();
	if (NAMED[value]) return NAMED[value];
	const hex = /^#([0-9a-f]{3,8})$/.exec(value)?.[1];
	if (hex) {
		// Avec une opacité (4e ou 4e paire de chiffres), une couleur presque transparente ne compte pas.
		if (hex.length === 3 || hex.length === 4) {
			if (hex.length === 4 && Number.parseInt(hex[3], 16) < 8) return '';
			return `#${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`;
		}
		if (hex.length === 6 || hex.length === 8) {
			if (hex.length === 8 && Number.parseInt(hex.slice(6), 16) < 128) return '';
			return `#${hex.slice(0, 6)}`;
		}
		return '';
	}
	const call = /^(rgba?|hsla?)\(([^()]{1,80})\)$/.exec(value);
	if (!call) return '';
	const parts = call[2].split(/[\s,/]+/).filter(Boolean);
	if (parts.length < 3) return '';
	// Une couleur presque transparente ne dit rien de ce qui se voit.
	if (parts[3] !== undefined && Number.parseFloat(parts[3]) < (parts[3].endsWith('%') ? 50 : 0.5)) return '';
	const numbers = parts.slice(0, 3).map((part) => Number.parseFloat(part));
	if (numbers.some((number) => !Number.isFinite(number))) return '';
	if (call[1].startsWith('hsl')) return hslToHex(((numbers[0] % 360) + 360) % 360, numbers[1], numbers[2]);
	const scale = (part: string, number: number) => (part.endsWith('%') ? (number * 255) / 100 : number);
	return `#${hex2(scale(parts[0], numbers[0]))}${hex2(scale(parts[1], numbers[1]))}${hex2(scale(parts[2], numbers[2]))}`;
}

/** Écart entre la composante la plus forte et la plus faible : 0 pour un gris, 255 pour une couleur vive. */
function chroma(color: string): number {
	const channels = [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16));
	return Math.max(...channels) - Math.min(...channels);
}

/** Première police nommée d'une pile, et la famille générique annoncée à la fin. */
export function readFontStack(stack: string): FontSeen | null {
	if (stack.length > MAX_FONT_STACK) return null;
	const names = withoutImportant(stack)
		.split(',')
		.map((name) => name.trim().replace(/^["']|["']$/g, ''))
		.filter(Boolean);
	const family = names.find((name) => !GENERIC_FONTS.has(name.toLowerCase()) && !name.startsWith('var('));
	// Le nom revient à un assistant : rien d'autre qu'un nom de police ne doit pouvoir y tenir.
	if (!family || !FONT_NAME.test(family)) return null;
	const generic = names.map((name) => name.toLowerCase()).find((name) => name === 'serif' || name === 'sans-serif' || name === 'monospace' || name === 'ui-serif' || name === 'ui-sans-serif' || name === 'ui-monospace' || name === 'system-ui');
	const kind = !generic ? 'unknown' : generic.includes('mono') ? 'monospace' : generic === 'serif' || generic === 'ui-serif' ? 'serif' : 'sans-serif';
	return { family, kind };
}

interface Rule {
	selectors: string[];
	declarations: Map<string, string>;
}

/** Feuille de style sans ses commentaires, lue par repères : un commentaire jamais fermé emporte la fin. */
function withoutComments(css: string): string {
	let out = '';
	let at = 0;
	for (;;) {
		const open = css.indexOf('/*', at);
		if (open < 0) return out + css.slice(at);
		out += `${css.slice(at, open)} `;
		const close = css.indexOf('*/', open + 2);
		if (close < 0) return out;
		at = close + 2;
	}
}

/**
 * Règles d'une feuille de style, celles des blocs `@media` et `@supports` comprises. Lecture par
 * accolades, à temps proportionnel à la taille : pas d'analyse complète de CSS, ce n'est pas utile ici.
 */
export function readRules(css: string): Rule[] {
	const text = withoutComments(css.slice(0, MAX_CSS_CHARS));
	const rules: Rule[] = [];
	let at = 0;
	while (at < text.length && rules.length < MAX_RULES) {
		const open = text.indexOf('{', at);
		if (open < 0) break;
		// Ce qui précède l'accolade, sans les fermetures de blocs ni les instructions sans bloc
		// (`@charset …;`, `@import …;`) laissées par le tour d'avant.
		const before = text.slice(at, open);
		const prelude = before.slice(Math.max(before.lastIndexOf('}'), before.lastIndexOf(';')) + 1).trim();
		if (prelude.startsWith('@')) {
			// Bloc qui contient des règles à lire : on entre dedans, ses fermetures sont ignorées plus haut.
			if (/^@(?:media|supports|layer|container|document)\b/i.test(prelude.slice(0, 20)) && !SKIPPED_CONDITION.test(prelude.slice(0, MAX_SELECTOR))) {
				at = open + 1;
				continue;
			}
			// Tout autre bloc (`@keyframes`, `@font-face`, impression, thème sombre) est sauté en entier.
			at = endOfBlock(text, open);
			continue;
		}
		const close = text.indexOf('}', open);
		if (close < 0) break;
		const declarations = new Map<string, string>();
		for (const part of text.slice(open + 1, close).split(';')) {
			const colon = part.indexOf(':');
			if (colon <= 0 || part.length > MAX_VALUE) continue;
			declarations.set(part.slice(0, colon).trim().toLowerCase(), part.slice(colon + 1).trim());
		}
		if (declarations.size > 0 && prelude.length <= MAX_VALUE) {
			const selectors = prelude
				.split(',')
				.map((selector) => selector.trim().toLowerCase())
				.filter((selector) => selector.length > 0 && selector.length <= MAX_SELECTOR);
			if (selectors.length > 0) rules.push({ selectors, declarations });
		}
		at = close + 1;
	}
	return rules;
}

/** Position qui suit l'accolade fermant le bloc ouvert en `open`, blocs imbriqués compris. */
function endOfBlock(text: string, open: number): number {
	let depth = 0;
	for (let at = open; at < text.length; at += 1) {
		const char = text.charCodeAt(at);
		if (char === 123) depth += 1;
		else if (char === 125) {
			depth -= 1;
			if (depth === 0) return at + 1;
		}
	}
	return text.length;
}

const targets = (selector: string, pattern: RegExp) => pattern.test(selector);
const PAGE = /^(?:html|body|:root|html\s+body)$/;
const TITLE = /(?:^|[\s>+~,])h[1-3](?![\w-])(?!\s*[\w.#[])/;
const LINK = /(?:^|[\s>])a(?::(?:link|not\([^)]{0,80}\)))?$/;
const BUTTON = /(?:^|[\s>.])(?:button|btn|wp-block-button__link|wp-element-button|cta)(?![\w-])|\[type=["']?submit/;
/** Règle qui vise tous les liens, et pas ceux d'une zone (pied de page sombre, bandeau). */
const EVERY_LINK = /^a(?::(?:link|not\([^)]{0,80}\)))?$/;
/** Un bouton survolé, désactivé ou d'alerte ne donne pas la couleur du site. */
const BUTTON_STATE = /:hover|:focus|:active|:disabled|danger|error|warning|disabled/;

/** Allure d'un site à partir de ses feuilles de style, dans l'ordre où la page les charge. */
export function readLook(sheets: string[], themeColor = ''): SiteLook {
	const rules = sheets.flatMap(readRules);
	const variables = new Map<string, string>();
	for (const rule of rules) {
		for (const [name, value] of rule.declarations) {
			if (name.startsWith('--') && value.length <= MAX_VARIABLE && variables.size < MAX_VARIABLES && !variables.has(name)) variables.set(name, value);
		}
	}

	/** Valeur d'une déclaration, variables remplacées (trois niveaux au plus). */
	function resolve(value: string | undefined): string {
		let current = value ?? '';
		// Trois niveaux au plus, et une longueur bornée à chaque tour : des variables qui se citent
		// en chaîne ne peuvent ni boucler ni faire grossir la valeur sans fin.
		for (let depth = 0; depth < 3 && current.includes('var('); depth += 1) {
			if (current.length > MAX_RESOLVED) return '';
			current = current.replace(
				/var\(\s*(--[\w-]{1,80})\s*(?:,\s*([^(),]{0,100}(?:\([^()]{0,100}\))?))?\s*\)/g,
				(_, name: string, fallback?: string) => variables.get(name) ?? fallback ?? ''
			);
		}
		return current.length > MAX_RESOLVED ? '' : current.trim();
	}
	const colorOf = (rule: Rule, ...properties: string[]) => {
		for (const property of properties) {
			const color = normalizeColor(resolve(rule.declarations.get(property)));
			if (color) return color;
		}
		return '';
	};

	const look: SiteLook = { colors: {}, palette: [], fonts: {} };
	const counts = new Map<string, number>();
	const buttonColors: string[] = [];
	let everyLink = '';
	/** Couleurs de liens données pour une zone du site (contenu, pied de page, bandeau). */
	const zoneLinks: string[] = [];
	for (const rule of rules) {
		for (const property of ['color', 'background-color', 'background', 'border-color']) {
			const color = normalizeColor(resolve(rule.declarations.get(property)));
			if (color) counts.set(color, (counts.get(color) ?? 0) + 1);
		}
		// La dernière règle qui parle gagne, comme dans la cascade à spécificité égale.
		if (rule.selectors.some((selector) => targets(selector, PAGE))) {
			look.colors.background = colorOf(rule, 'background-color', 'background') || look.colors.background;
			look.colors.text = colorOf(rule, 'color') || look.colors.text;
			look.fonts.body = readFontStack(resolve(rule.declarations.get('font-family'))) ?? look.fonts.body;
		}
		if (rule.selectors.some((selector) => targets(selector, TITLE))) {
			look.colors.heading = colorOf(rule, 'color') || look.colors.heading;
			look.fonts.heading = readFontStack(resolve(rule.declarations.get('font-family'))) ?? look.fonts.heading;
		}
		// La couleur des liens du site vient d'une règle qui les vise tous ; celle d'une zone ne sert que faute de mieux.
		if (rule.selectors.some((selector) => targets(selector, EVERY_LINK))) everyLink = colorOf(rule, 'color') || everyLink;
		else if (rule.selectors.some((selector) => targets(selector, LINK))) {
			const color = colorOf(rule, 'color');
			if (color && zoneLinks.length < 200) zoneLinks.push(color);
		}
		if (rule.selectors.some((selector) => targets(selector, BUTTON) && !BUTTON_STATE.test(selector))) {
			const background = colorOf(rule, 'background-color', 'background');
			if (background) buttonColors.push(background);
			const radius = /^\d{1,3}(?:\.\d{1,2})?(?:px|rem|em)$/.exec(resolve(rule.declarations.get('border-radius')))?.[0];
			if (radius) look.borderRadius = radius;
		}
	}

	// Jeux de couleurs nommés par le thème (WordPress et consorts) : plus sûrs que ce que les règles laissent deviner.
	const preset = (...names: string[]) => {
		for (const name of names) {
			const color = normalizeColor(resolve(variables.get(name)));
			if (color) return color;
		}
		return '';
	};
	look.colors.background ||= preset('--wp--preset--color--base', '--background', '--color-background', '--bg') || undefined;
	look.colors.text ||= preset('--wp--preset--color--contrast', '--foreground', '--color-text', '--text') || undefined;
	const named = preset('--wp--preset--color--accent', '--wp--preset--color--primary', '--accent', '--color-accent', '--primary', '--color-primary', '--brand', '--color-brand');

	// Couleur des liens : une règle qui les vise tous, sauf si elle ne fait que reprendre la couleur
	// du texte (remise à zéro d'un thème) ; alors, ou à défaut, celle de la zone qui s'en distingue
	// le plus. Un lien de la couleur du fond est celui d'une zone inversée et ne dit rien.
	const tells = (color: string) => color !== '' && color !== look.colors.background && color !== look.colors.text;
	const zoneLink = zoneLinks.filter(tells).sort((a, b) => chroma(b) - chroma(a))[0] ?? '';
	const link = tells(everyLink) ? everyLink : zoneLink || (everyLink !== look.colors.background ? everyLink : '');
	if (link) look.colors.link = link;

	look.palette = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, MAX_PALETTE).map(([color]) => color);
	// L'accent est une couleur qui se distingue : un bouton gris ou blanc n'en donne pas.
	const vivid = (color: string | undefined) => (color && chroma(color) >= 40 && color !== look.colors.background ? color : '');
	const accent = vivid(named) || buttonColors.map(vivid).find(Boolean) || vivid(normalizeColor(themeColor)) || vivid(look.colors.link) || look.palette.map(vivid).find(Boolean) || named || buttonColors.at(-1);
	if (accent) look.colors.accent = accent;
	for (const key of Object.keys(look.colors) as Array<keyof SiteLook['colors']>) if (!look.colors[key]) delete look.colors[key];
	return look;
}

/** Feuilles de style d'une page : ses balises `<style>`, ses liens, sa couleur de thème. */
export function styleSourcesOf(html: string, pageUrl: string): PageStyleSources {
	const sources: PageStyleSources = { inline: '', stylesheets: [], themeColor: '' };
	let inStyle = false;
	const parser = new Parser(
		{
			onopentag(name, attributes) {
				if (name === 'style') inStyle = true;
				else if (name === 'link' && /(?:^|\s)stylesheet(?:\s|$)/i.test(attributes.rel ?? '') && attributes.href && URL.canParse(attributes.href, pageUrl)) {
					const url = new URL(attributes.href, pageUrl);
					if (url.protocol === 'https:' && sources.stylesheets.length < 20) sources.stylesheets.push(url.href);
				} else if (name === 'meta' && (attributes.name ?? '').toLowerCase() === 'theme-color') sources.themeColor = (attributes.content ?? '').trim().slice(0, 40);
			},
			ontext(text) {
				if (inStyle && sources.inline.length < MAX_CSS_CHARS) sources.inline += text;
			},
			onclosetag(name) {
				if (name === 'style') {
					inStyle = false;
					sources.inline += '\n';
				}
			}
		},
		{ decodeEntities: true, lowerCaseTags: true, lowerCaseAttributeNames: true }
	);
	parser.write(html);
	parser.end();
	return sources;
}
