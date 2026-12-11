/**
 * LIGHTFRAME — Outils MCP : redirections du site.
 *
 * Mêmes règles que l'écran Référencement : la lecture est ouverte aux auteurs, l'ajout aux
 * éditeurs ; une redirection change le site public, elle passe donc par l'accord de la personne.
 * Les problèmes sont ceux que l'administration affiche (redirect-issues.ts).
 */
import * as z from 'zod';
import { deleteRedirect, getRedirect, listNotFound, listRedirects, saveRedirect, validateRedirect } from '#lib/db/redirects.js';
import { getServerD1 } from '#lib/db/server.js';
import { siteLivePages } from '#lib/server/seo-redirects.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import {
	checkCandidate,
	detectRedirectIssues,
	suggestDestination,
	type RedirectIssue
} from '#lib/utils/redirect-issues.js';
import { LIVE_WRITE, READ_ONLY, approvalIdSchema, awaitingApproval, defineTool, eventOf, failure, liveWriteDone, offsetSchema, pageOf, success } from './shared.js';

const NO_DATABASE = 'The site database is not available: redirects cannot be read or changed here.';
const NOT_FOUND_SHOWN = 50;

/** Ce qui ne va pas et comment le corriger, pour l'assistant. */
export function describeIssue(issue: RedirectIssue): { code: string; problem: string; fix: string } {
	const trail = (issue.path ?? []).join(' -> ');
	const fixTo = issue.fix?.kind === 'retarget' ? issue.fix.to : '';
	switch (issue.code) {
		case 'loop':
			return { code: issue.code, problem: `These redirects send to each other (${trail}): the browser gives up.`, fix: 'Point one of them to a live page.' };
		case 'chain':
			return { code: issue.code, problem: `Visitors go through several redirects (${trail}).`, fix: `Point this redirect straight to ${fixTo} with redirect_add.` };
		case 'duplicate':
			return { code: issue.code, problem: 'Another redirect already starts from this address: this one is never used.', fix: 'The user can delete it in the admin.' };
		case 'shadowed':
			return { code: issue.code, problem: 'A live page uses this address: the page wins, so the redirect never applies.', fix: 'The user can delete it in the admin.' };
		case 'missing_target':
			return { code: issue.code, problem: 'No live page at the destination: visitors land on a "not found" page.', fix: 'Choose another destination from live_pages, or publish the page.' };
		case 'trailing_slash':
			return { code: issue.code, problem: 'The destination ends with "/" while the page has none.', fix: `Use ${fixTo}.` };
		case 'uppercase':
			return { code: issue.code, problem: 'Addresses are case-sensitive and the page is written differently.', fix: `Use ${fixTo}.` };
	}
}

const redirectsList = defineTool(
	{
		name: 'redirects_list',
		title: 'Read the redirects of the site',
		description:
			'Redirects of the site (old address -> new address), each with the problems found (loop, chain, duplicate, redirect hidden by a live page, destination not found, trailing slash, capital letters) and how to fix them. Also returns the live pages you can point to, and the addresses visitors asked for that do not exist (404s), with a suggested destination when one is clear. A redirect only applies to addresses that answer 404: a live page always wins.',
		inputSchema: z.object({ site_id: z.string(), offset: offsetSchema }),
		annotations: READ_ONLY
	},
	async (caller, input) => {
		const { site } = await requireSiteAccess(eventOf(caller), input.site_id, 'author');
		const db = getServerD1();
		if (!db) return failure(NO_DATABASE);
		const [rows, livePages, notFound] = await Promise.all([listRedirects(db, site.id), siteLivePages(db, site), listNotFound(db, site.id)]);
		const issues = detectRedirectIssues(rows, livePages.map((entry) => entry.path));
		const { slice, next_offset } = pageOf(rows, input.offset);
		const livePaths = new Set(livePages.map((entry) => entry.path));
		const broken = notFound.filter((entry) => !livePaths.has(entry.path)).slice(0, NOT_FOUND_SHOWN);
		return success({
			conclusion: `${rows.length} redirect(s), ${issues.size} with a problem; ${broken.length} address(es) not found recently.`,
			redirects: slice.map((row) => ({
				id: row.id,
				from: row.from_path,
				to: row.to_path,
				temporary: row.status_code === 302,
				created_automatically: row.source === 'auto',
				visits: row.hits,
				last_visit_at: row.last_hit_at,
				problems: (issues.get(row.id) ?? []).map(describeIssue)
			})),
			next_offset,
			live_pages: livePages,
			not_found: broken.map((entry) => ({
				path: entry.path,
				visits: entry.hits,
				last_seen_at: entry.last_seen_at,
				suggested_destination: suggestDestination(entry.path, livePages)
			}))
		});
	}
);

const redirectAdd = defineTool(
	{
		name: 'redirect_add',
		title: 'Add or change a redirect',
		description:
			'Sends visitors from an old address of the site to a new one (a path of the site, or a full https:// address). A redirect that already starts from the same address is replaced. temporary: true only when the old address will come back soon; by default the redirect is permanent and search engines move the ranking to the new address. It changes the public site at once, so it needs the user\'s agreement: the first call returns a summary and an approval_url for them to accept on the site. Read redirects_list first: refused when a live page uses the old address, or when it would make a loop.',
		inputSchema: z.object({
			site_id: z.string(),
			from: z.string().trim().min(1).max(300).describe('Old address, a path starting with "/".'),
			to: z.string().trim().min(1).max(500).describe('New address: a path of the site from live_pages, or a full https:// address.'),
			temporary: z.boolean().default(false),
			approval_id: approvalIdSchema
		}),
		annotations: LIVE_WRITE
	},
	async (caller, input) => {
		const { site } = await requireSiteAccess(eventOf(caller), input.site_id, 'editor');
		const db = getServerD1();
		if (!db) return failure(NO_DATABASE);
		let normalized: { from: string; to: string };
		try {
			normalized = validateRedirect(input.from, input.to);
		} catch (cause) {
			return failure(cause instanceof Error ? cause.message : 'Redirect refused.');
		}
		const [rows, livePages] = await Promise.all([listRedirects(db, site.id), siteLivePages(db, site)]);
		const { issues, replaces } = checkCandidate(normalized, rows, livePages.map((entry) => entry.path));
		const blocking = issues.find((issue) => issue.code === 'shadowed' || issue.code === 'loop');
		if (blocking) {
			const described = describeIssue(blocking);
			return failure(`${described.problem} ${blocking.code === 'shadowed' ? 'Pick an old address that no live page uses.' : described.fix}`);
		}

		const status = input.temporary ? 302 : 301;
		const request = { site_id: site.id, from: normalized.from, to: normalized.to, temporary: input.temporary };
		const summary = `Redirect ${normalized.from} to ${normalized.to} (${input.temporary ? 'temporary' : 'permanent'}).${replaces ? ` It replaces the redirect to ${replaces.to_path}.` : ''} Visitors are sent there at once.`;
		const pending = await awaitingApproval(caller, {
			tool: 'redirect_add',
			siteId: site.id,
			request,
			approvalId: input.approval_id,
			summary,
			details: { kind: 'redirect_add', from: normalized.from, to: normalized.to, temporary: input.temporary, replaces: replaces?.to_path ?? null }
		});
		if (pending) return pending;

		try {
			await saveRedirect(db, { siteId: site.id, from: normalized.from, to: normalized.to, status, source: 'manual' });
		} catch (cause) {
			return failure(cause instanceof Error ? cause.message : 'Redirect refused.');
		}
		return liveWriteDone(
			caller,
			{ tool: 'redirect_add', siteId: site.id, summary: `redirect ${normalized.from} -> ${normalized.to}` },
			{
				conclusion: `${normalized.from} now redirects to ${normalized.to}.`,
				// Une chaîne est raccourcie à l'enregistrement : il ne reste à signaler que le reste.
				warnings: issues.filter((issue) => issue.code !== 'chain').map(describeIssue)
			}
		);
	}
);

const redirectDelete = defineTool(
	{
		name: 'redirect_delete',
		title: 'Delete a redirect',
		description: 'Deletes a redirect rule from the site (pass redirect_id from redirects_list). Needs editor role and user approval.',
		inputSchema: z.object({
			site_id: z.string(),
			redirect_id: z.string().trim().min(1).describe('Redirect id from redirects_list.'),
			approval_id: approvalIdSchema
		}),
		annotations: { ...LIVE_WRITE, destructiveHint: true }
	},
	async (caller, input) => {
		const { site } = await requireSiteAccess(eventOf(caller), input.site_id, 'editor');
		const db = getServerD1();
		if (!db) return failure(NO_DATABASE);
		const existing = await getRedirect(db, site.id, input.redirect_id);
		if (!existing) return failure('Redirect not found on this site. Call redirects_list first.');

		const summary = `Delete redirect ${existing.from_path} -> ${existing.to_path}.`;
		const pending = await awaitingApproval(caller, {
			tool: 'redirect_delete',
			siteId: site.id,
			request: { site_id: site.id, redirect_id: existing.id },
			approvalId: input.approval_id,
			summary,
			details: { kind: 'redirect_delete', from: existing.from_path, to: existing.to_path }
		});
		if (pending) return pending;

		await deleteRedirect(db, site.id, existing.id);
		return liveWriteDone(
			caller,
			{ tool: 'redirect_delete', siteId: site.id, summary },
			{ conclusion: `Redirect ${existing.from_path} -> ${existing.to_path} deleted.` }
		);
	}
);

export const redirectTools = [redirectsList, redirectAdd, redirectDelete];
