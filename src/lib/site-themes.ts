/**
 * LIGHTFRAME — Thèmes de départ d'un site (couleurs, polices, arrondi).
 * Partagés par l'écran de premier lancement (/setup) et la page Apparence > Thèmes.
 */

import { m } from '#lib/paraglide/messages.js';
import type { GlobalStyles } from '#lib/types/index.js';

export type SiteThemeId = 'minimal' | 'galerie' | 'sombre';

type ThemeColors = Required<NonNullable<GlobalStyles['colors']>>;

export interface SiteTheme {
	id: SiteThemeId;
	name: () => string;
	description: () => string;
	colors: Omit<ThemeColors, 'secondary'>;
	fonts: { heading: string; body: string };
	borderRadius: string;
}

export const SITE_THEMES: readonly SiteTheme[] = [
	{
		id: 'minimal',
		name: () => m.setup_p_minimal(),
		description: () => m.theme_desc_minimal(),
		colors: { background: '#ffffff', text: '#111111', muted: '#6b7280', primary: '#111111', accent: '#6366f1', border: '#e5e7eb' },
		fonts: { heading: "'Inter', system-ui, sans-serif", body: "'Inter', system-ui, sans-serif" },
		borderRadius: '10px'
	},
	{
		id: 'galerie',
		name: () => m.setup_p_gallery(),
		description: () => m.theme_desc_gallery(),
		colors: { background: '#faf9f7', text: '#1a1a1a', muted: '#6b6b6b', primary: '#1a1a1a', accent: '#b45309', border: '#e7e2da' },
		fonts: { heading: "'Playfair Display', Georgia, serif", body: 'Georgia, "Times New Roman", serif' },
		borderRadius: '2px'
	},
	{
		id: 'sombre',
		name: () => m.setup_p_dark(),
		description: () => m.theme_desc_dark(),
		colors: { background: '#0a0a0a', text: '#fafafa', muted: '#a1a1aa', primary: '#fafafa', accent: '#6366f1', border: '#27272a' },
		fonts: { heading: "'Inter', system-ui, sans-serif", body: "'Inter', system-ui, sans-serif" },
		borderRadius: '12px'
	}
];

export function siteTheme(id: SiteThemeId): SiteTheme {
	const theme = SITE_THEMES.find((candidate) => candidate.id === id);
	if (!theme) throw new Error(`Unknown site theme: ${id}`);
	return theme;
}

/** Styles du site une fois le thème appliqué : animations et espacements réglés à part sont conservés. */
export function applySiteTheme(current: GlobalStyles, theme: SiteTheme): GlobalStyles {
	return {
		...current,
		colors: { ...theme.colors },
		fonts: { ...theme.fonts },
		borderRadius: theme.borderRadius
	};
}

/** Thème dont le site porte exactement les couleurs, polices et arrondi ; `null` si les styles ont été personnalisés. */
export function activeSiteThemeId(styles: GlobalStyles): SiteThemeId | null {
	const same = (a: string | undefined, b: string) => (a ?? '').trim().toLowerCase() === b.toLowerCase();
	const match = SITE_THEMES.find(
		(theme) =>
			(Object.keys(theme.colors) as (keyof SiteTheme['colors'])[]).every((key) =>
				same(styles.colors?.[key], theme.colors[key])
			) &&
			same(styles.fonts?.heading, theme.fonts.heading) &&
			same(styles.fonts?.body, theme.fonts.body) &&
			same(styles.borderRadius, theme.borderRadius)
	);
	return match?.id ?? null;
}
