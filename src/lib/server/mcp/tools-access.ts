/**
 * LIGHTFRAME — Outil MCP : un assistant rend l'accès à un site qu'on lui avait ouvert.
 *
 * Il peut seulement retirer le sien : ouvrir un site reste le choix d'une personne connectée à
 * l'administration, avec sa double authentification (voir site-grants.ts).
 */
import * as z from 'zod';
import { getServerD1 } from '#lib/db/server.js';
import { recordSecurityEvent, securityDb } from '#lib/server/security/events.js';
import { revokeAssistantPreviewLinks } from '#lib/server/preview.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { revokeSite } from './site-grants.js';
import { DRAFT_WRITE, defineTool, eventOf, failure, success } from './shared.js';

const siteAccessRevoke = defineTool(
	{
		name: 'site_access_revoke',
		title: 'Give up access to a site',
		description:
			'Removes your own access to one site, at once, when the user asks you to (for example once the site is handed over to someone else). The other sites open to you stay open. Only the user can open the site to you again, from "Connect an AI" in the administration.',
		inputSchema: z.object({ site_id: z.string().describe('From site_overview.') }),
		annotations: DRAFT_WRITE
	},
	async (caller, input) => {
		const { site } = await requireSiteAccess(eventOf(caller), input.site_id, 'author');
		const db = getServerD1();
		if (!db) return failure('The site database is not available: the access cannot be removed.');
		await revokeSite(db, { userId: caller.userId, clientId: caller.clientId }, site.id);
		// Les liens d'aperçu reçus pendant le travail ne doivent pas survivre à l'accès.
		await revokeAssistantPreviewLinks(db, [site.id]);
		const journal = securityDb();
		if (journal) {
			await recordSecurityEvent(journal, {
				kind: 'assistant_site_revoked',
				context: caller.context,
				siteId: site.id,
				userId: caller.userId,
				email: caller.email,
				detail: { clientId: caller.clientId, by: 'assistant' }
			});
		}
		return success({ conclusion: `You no longer have access to "${site.name}". Only the user can open it to you again, from "Connect an AI" in the administration.` });
	}
);

export const accessTools = [siteAccessRevoke];
