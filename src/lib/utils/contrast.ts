/**
 * LIGHTFRAME — Couleur de texte lisible sur une couleur de fond du site.
 */

/** Luminance relative WCAG d'une couleur hexadécimale (#rgb, #rrggbb, #rrggbbaa) ; `null` pour un autre format. */
function luminance(color: string): number | null {
	const hex = color.trim().replace(/^#/, '');
	if (!/^(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(hex)) return null;
	const full = hex.length === 3 ? [...hex].map((digit) => digit + digit).join('') : hex.slice(0, 6);
	const [red, green, blue] = [0, 2, 4].map((start) => {
		const channel = parseInt(full.slice(start, start + 2), 16) / 255;
		return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/**
 * Noir ou blanc, selon ce qui se lit le mieux sur ce fond. `undefined` quand la couleur n'est pas
 * hexadécimale : l'appelant garde alors sa couleur de texte par défaut.
 */
export function readableOn(background: string | undefined): string | undefined {
	if (!background) return undefined;
	const value = luminance(background);
	if (value === null) return undefined;
	// Rapport de contraste avec le blanc (1.05 / (L + 0.05)) contre le noir ((L + 0.05) / 0.05).
	return 1.05 / (value + 0.05) >= (value + 0.05) / 0.05 ? '#ffffff' : '#111827';
}
