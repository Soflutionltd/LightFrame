/**
 * LIGHTFRAME — Repères de mise en forme d'un texte à traduire (`<1>…</1>`, `<br/>`, voir rich.ts).
 *
 * Un moteur qui traduit du HTML (Lingojet, dans le navigateur) ne connaît pas ces repères : ils
 * lui sont donnés sous forme de balises `<span data-lf="1">…</span>` et `<br>`, qu'il replace
 * autour des mots traduits, puis ramenés à leur forme d'origine. Rien d'autre que ces deux balises
 * n'est accepté au retour.
 */
import { isTranslatable } from './strings.js';

/** Morceaux d'un texte à repères : le texte entre les repères, et les repères eux-mêmes. */
export function markedPieces(text: string): Array<{ text: string; translate: boolean }> {
	return (text.match(/<\/?\d+>|<br\/>|[^<]+|</g) ?? []).map((piece) => ({ text: piece, translate: !/^<\/?\d+>$|^<br\/>$/.test(piece) && isTranslatable(piece) }));
}

/** Texte à repères vers le HTML donné au moteur. Les séquences `&lt;`, `&gt;` et `&amp;` y sont déjà du HTML. */
export function markedToHtml(text: string): string {
	return text
		.replace(/<(\d+)>/g, '<span data-lf="$1">')
		.replace(/<\/\d+>/g, '</span>')
		.replace(/<br\/>/g, '<br>');
}

const NAMED_ENTITIES: Record<string, string> = { quot: '"', apos: "'", nbsp: ' ' };

/** Texte entre deux balises : seules `&lt;`, `&gt;` et `&amp;` restent des séquences, comme dans l'original. */
function normalizeText(text: string): string {
	return text
		.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]+);?|&/gi, (whole, name: string | undefined) => {
			if (!name) return '&';
			const lower = name.toLowerCase();
			if (lower === 'lt') return '<';
			if (lower === 'gt') return '>';
			if (lower === 'amp') return '&';
			if (lower in NAMED_ENTITIES) return NAMED_ENTITIES[lower];
			if (!lower.startsWith('#')) return whole;
			const code = lower.startsWith('#x') ? Number.parseInt(lower.slice(2), 16) : Number(lower.slice(1));
			return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : whole;
		})
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;');
}

/**
 * HTML rendu par le moteur vers un texte à repères ; null si une balise n'est pas un repère
 * (autre élément, `span` sans numéro, balise fermante en trop ou manquante). Le résultat reste à
 * comparer à l'original avec `isValidMarked` : un repère perdu ou imbriqué y est refusé.
 */
export function htmlToMarked(html: string): string | null {
	const open: string[] = [];
	let out = '';
	let consumed = 0;
	for (const match of html.matchAll(/<[^<>]*>|[^<]+|</g)) {
		if (match.index !== consumed) return null;
		consumed += match[0].length;
		const piece = match[0];
		if (!piece.startsWith('<')) {
			out += normalizeText(piece);
			continue;
		}
		if (/^<br\s*\/?>$/i.test(piece)) {
			out += '<br/>';
			continue;
		}
		if (/^<\/span\s*>$/i.test(piece)) {
			const number = open.pop();
			if (number === undefined) return null;
			out += `</${number}>`;
			continue;
		}
		const span = /^<span\s+data-lf=(?:"(\d{1,4})"|'(\d{1,4})'|(\d{1,4}))\s*>$/i.exec(piece);
		if (!span) return null;
		const number = String(Number(span[1] ?? span[2] ?? span[3]));
		open.push(number);
		out += `<${number}>`;
	}
	return consumed === html.length && open.length === 0 ? out : null;
}
