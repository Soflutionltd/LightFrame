/**
 * LIGHTFRAME — Attribut `style` d'un bloc à partir de ses `styles`.
 *
 * Les gabarits et l'éditeur écrivent les propriétés en camelCase (`fontSize`),
 * que le navigateur ignore dans un attribut `style` : elles sont converties en
 * kebab-case. Les noms déjà en kebab-case et les variables CSS (`--x`) passent tels quels.
 */

function cssProperty(key: string): string {
	if (key.startsWith('--')) return key;
	return key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

export function blockStyle(styles: Record<string, string> | undefined): string {
	return Object.entries(styles ?? {})
		.map(([key, value]) => `${cssProperty(key)}: ${value}`)
		.join('; ');
}
