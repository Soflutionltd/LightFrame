/**
 * LIGHTFRAME — Outils MCP du journal d'erreurs du site (auto-diagnostic et résolution par l'IA).
 */
import * as z from 'zod';
import { getServerD1 } from '#lib/db/server.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { listSiteErrors, resolveSiteError } from '#lib/server/site-errors.js';
import { DRAFT_WRITE, READ_ONLY, defineTool, eventOf, failure, success } from './shared.js';

const NO_DATABASE = 'The site database is not available: error logs cannot be read here.';

const siteErrorsList = defineTool(
	{
		name: 'site_errors_list',
		title: 'List recent site runtime errors',
		description:
			'Lists recent runtime errors recorded on the site (server 5xx, browser client errors, and satellite extension errors) with stack traces, paths, and occurrence counts. Call this when the user reports a bug or crash so you can diagnose and fix it directly.',
		inputSchema: z.object({
			site_id: z.string().describe('Site id from site_overview.'),
			source: z.enum(['all', 'server', 'client', 'satellite']).default('all'),
			include_resolved: z.boolean().default(false),
			limit: z.number().int().min(1).max(100).default(30)
		}),
		annotations: READ_ONLY
	},
	async (caller, input) => {
		const { site } = await requireSiteAccess(eventOf(caller), input.site_id, 'author');
		const d1 = getServerD1();
		if (!d1) return failure(NO_DATABASE);

		const errors = await listSiteErrors(d1, site.id, {
			source: input.source,
			includeResolved: input.include_resolved,
			limit: input.limit
		});
		return success({
			conclusion:
				errors.length > 0
					? `${errors.length} error(s) recorded on "${site.name}". Inspect the stack traces and paths to fix them or roll back.`
					: `No open runtime errors recorded on "${site.name}".`,
			errors: errors.map((err) => ({
				id: err.id,
				source: err.source,
				level: err.level,
				status_code: err.statusCode,
				path: err.path,
				message: err.message,
				stack: err.stack,
				context: err.context,
				occurrences: err.occurrences,
				first_seen_at: err.firstSeenAt,
				last_seen_at: err.lastSeenAt,
				resolved_at: err.resolvedAt
			}))
		});
	}
);

const siteErrorResolve = defineTool(
	{
		name: 'site_error_resolve',
		title: 'Mark a site runtime error as resolved',
		description: 'Marks a recorded site runtime error as resolved after fixing it. If the error happens again later, it automatically reopens.',
		inputSchema: z.object({
			site_id: z.string().describe('Site id from site_overview.'),
			error_id: z.string().trim().min(1).describe('Error id from site_errors_list.')
		}),
		annotations: DRAFT_WRITE
	},
	async (caller, input) => {
		const { site } = await requireSiteAccess(eventOf(caller), input.site_id, 'editor');
		const d1 = getServerD1();
		if (!d1) return failure(NO_DATABASE);

		const updated = await resolveSiteError(d1, site.id, input.error_id);
		if (!updated) return failure('Error entry not found for this site.');
		return success({
			conclusion: `Error ${input.error_id} marked as resolved.`,
			error_id: input.error_id
		});
	}
);

export const errorTools = [siteErrorsList, siteErrorResolve];
