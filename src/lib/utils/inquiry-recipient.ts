/**
 * LIGHTFRAME — Résolution sécurisée des destinataires e-mail d'un formulaire.
 *
 * L'adresse destinataire n'est jamais transmise par le navigateur dans un champ caché :
 * le formulaire public n'envoie que son `block_id`, et le serveur relit la prop
 * `recipientEmail` directement dans le contenu publié en base.
 */
import type { Block } from '#lib/types/index.js';

const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/;
export const MAX_FORM_RECIPIENTS = 3;

const FORM_COMPONENTS = new Set(['InquiryForm', 'CustomForm']);

/** Extrait jusqu'à 3 adresses e-mail valides et dédoublonnées d'une chaîne séparée par virgules/points-virgules. */
export function parseRecipientEmails(raw: unknown): string[] {
	if (typeof raw !== 'string') return [];
	const seen = new Set<string>();
	const emails: string[] = [];
	for (const part of raw.split(/[,;\n]+/)) {
		const normalized = part.trim().toLowerCase();
		if (!normalized || !EMAIL_RE.test(normalized) || seen.has(normalized)) continue;
		seen.add(normalized);
		emails.push(normalized);
		if (emails.length >= MAX_FORM_RECIPIENTS) break;
	}
	return emails;
}

/** Recherche récursive d'un bloc par identifiant dans un arbre de blocs. */
export function findBlockById(blocks: Block[] | undefined, blockId: string): Block | null {
	if (!blocks || !blockId) return null;
	for (const block of blocks) {
		if (block.id === blockId) return block;
		if (block.children?.length) {
			const nested = findBlockById(block.children, blockId);
			if (nested) return nested;
		}
	}
	return null;
}

/**
 * Résout la liste finale des destinataires d'une soumission :
 * 1. `props.recipientEmail` du bloc publié correspondant à `blockId` (page ou template part) ;
 * 2. sinon l'adresse par défaut du site (`site.settings.inquiryEmail` ou `INQUIRY_TO`).
 */
export function resolveFormRecipients(input: {
	blockId?: string | null;
	blockTrees?: Array<Block[] | undefined>;
	fallbackEmail?: string | null;
}): string[] {
	const targetId = typeof input.blockId === 'string' ? input.blockId.trim() : '';
	if (targetId && input.blockTrees) {
		for (const tree of input.blockTrees) {
			const block = findBlockById(tree, targetId);
			if (block && FORM_COMPONENTS.has(block.component)) {
				const fromBlock = parseRecipientEmails(block.props?.recipientEmail);
				if (fromBlock.length > 0) return fromBlock;
				break;
			}
		}
	}
	return parseRecipientEmails(input.fallbackEmail);
}
