/**
 * LIGHTFRAME — Corps d'article reçu par l'API de l'admin.
 */

import { error } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages.js';
import { RichTextError, cleanRichDoc, type RichDoc } from '#lib/utils/rich-text.js';

/**
 * Corps structuré envoyé par l'éditeur, nettoyé avant d'aller en base.
 * `undefined` : la requête n'y touche pas ; `null` : l'article repasse en texte brut.
 */
export function requestRichDoc(body: { content_doc?: unknown }): RichDoc | null | undefined {
	if (!('content_doc' in body) || body.content_doc === undefined) return undefined;
	if (body.content_doc === null) return null;
	try {
		return cleanRichDoc(body.content_doc);
	} catch (err) {
		if (err instanceof RichTextError) throw error(400, m.post_err_content());
		throw err;
	}
}
