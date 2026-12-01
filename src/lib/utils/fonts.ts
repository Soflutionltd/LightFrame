/**
 * LIGHTFRAME — Polices des sites publiés.
 *
 * Les polices proposées dans « Styles globaux » sont hébergées avec le site (fichiers Fontsource,
 * voir `site-fonts.ts`) : aucun serveur tiers n'est contacté, donc rien à déclarer côté RGPD.
 */

/** Polices web proposées, par leur identifiant Fontsource. */
export type FontKey = 'inter' | 'inter-tight' | 'geist' | 'instrument-serif' | 'playfair-display';

export interface FontOption {
	label: string;
	/** Pile CSS stockée dans `global_styles.fonts.*`. */
	value: string;
	/** Police web hébergée avec le site ; absente pour les polices système. */
	font?: FontKey;
}

export const FONT_OPTIONS: FontOption[] = [
	{ label: 'Système', value: 'system-ui, -apple-system, sans-serif' },
	{ label: 'Inter', value: "'Inter', system-ui, sans-serif", font: 'inter' },
	{
		label: 'Inter Tight',
		value: "'Inter Tight', 'Inter', system-ui, sans-serif",
		font: 'inter-tight'
	},
	{ label: 'Geist', value: "'Geist', system-ui, sans-serif", font: 'geist' },
	{
		label: 'Instrument Serif',
		value: "'Instrument Serif', Georgia, serif",
		font: 'instrument-serif'
	},
	{
		label: 'Playfair Display',
		value: "'Playfair Display', Georgia, serif",
		font: 'playfair-display'
	},
	{ label: 'Georgia (serif)', value: 'Georgia, "Times New Roman", serif' },
	{ label: 'Söhne / Grotesk', value: "'Söhne', 'Inter', sans-serif" }
];

/** Première famille d'une pile CSS, sans guillemets, en minuscules. */
function primaryFamily(stack: string): string {
	return (stack.split(',')[0] ?? '').trim().replace(/^['"]|['"]$/g, '').toLowerCase();
}

/**
 * Polices web utilisées par un site, sans doublon. Reconnaît une police par sa première
 * famille, ce qui couvre aussi les piles saisies à la main (« 'Inter', sans-serif »).
 */
export function selectedFontKeys(fonts: { heading?: string; body?: string } | undefined): FontKey[] {
	if (!fonts) return [];
	const keys = new Set<FontKey>();
	for (const stack of [fonts.heading, fonts.body]) {
		if (!stack) continue;
		const wanted = primaryFamily(stack);
		const match = FONT_OPTIONS.find((option) => option.font && primaryFamily(option.value) === wanted);
		if (match?.font) keys.add(match.font);
	}
	return [...keys];
}
