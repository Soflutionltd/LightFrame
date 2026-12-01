/**
 * LIGHTFRAME — Contrôle des réglages de blocs écrits par un assistant IA.
 */
import { isExecutableUrl } from '#lib/utils/safe-href.js';

function stringsOf(value: unknown, found: string[]): string[] {
	if (typeof value === 'string') found.push(value);
	else if (Array.isArray(value)) for (const entry of value) stringsOf(entry, found);
	else if (value && typeof value === 'object') for (const entry of Object.values(value)) stringsOf(entry, found);
	return found;
}

/**
 * Les réglages d'un bloc partent tels quels dans la page publique (liens des boutons, sources
 * d'images). L'assistant lit du contenu écrit par d'autres : un lien qui exécute du code est refusé
 * à l'écriture, quel que soit le réglage où il se trouve.
 */
export function unsafeBlockValue(blocks: unknown): string | null {
	return stringsOf(blocks, []).find(isExecutableUrl) ?? null;
}

export const UNSAFE_BLOCKS = 'A block setting holds a javascript:, vbscript: or data:text/html address. Use site paths or https:// addresses.';

/** Sites vers lesquels le brouillon envoie les visiteurs : montrés avant de publier. */
export function externalHosts(blocks: unknown): string[] {
	const hosts = new Set<string>();
	for (const text of stringsOf(blocks, [])) {
		const address = text.trim();
		if (/^https?:\/\//i.test(address) && URL.canParse(address)) hosts.add(new URL(address).host);
	}
	return [...hosts].sort();
}
