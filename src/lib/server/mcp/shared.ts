/**
 * LIGHTFRAME — Briques communes des outils MCP : qui appelle, forme des réponses, confirmation.
 */
import { isHttpError } from '@sveltejs/kit';
import type { CallToolResult } from '@modelcontextprotocol/server';
import * as z from 'zod';
import { RevisionConflictError } from '#lib/db/types.js';
import { PostConflictError } from '#lib/server/post-drafts.js';
import { getServerD1 } from '#lib/db/server.js';
import { appSitePathToAdmin } from '#lib/server/mono-admin.js';
import { isSiteInstance } from '#lib/server/site-loader.js';
import type { ApprovalDetails } from '#lib/utils/mcp-approval.js';
import { recordSecurityEvent, securityDb, type RequestContext } from '#lib/server/security/events.js';
import { consumeApproval, createApproval, getAutonomy } from './approvals.js';
import type { AssistantAction } from './site-grants.js';
import { checkpointBefore } from '#lib/server/backup/before-change.js';

/** Qui appelle : chaque outil agit avec les droits de ce compte, et de lui seul. */
export interface McpCaller {
	userId: string;
	/** Assistant qui appelle (`client_id` OAuth) : il n'agit que sur les sites qu'on lui a ouverts. */
	clientId: string;
	/** Adresse du site, pour les liens rendus à l'assistant. */
	origin: string;
	/** Adresse e-mail du compte et provenance de l'appel, pour le journal de sécurité. */
	email: string | null;
	context: RequestContext;
	/** Outils que ce serveur propose : un assistant dont la liste est ancienne s'en aperçoit. */
	toolNames: readonly string[];
	/** Ce que fait l'outil en cours (lire, modifier, publier), affiché dans la présence du site. */
	action?: AssistantAction;
}

/** Nature d'un outil pour la présence : un outil qui met en ligne publie, un outil sans écriture lit. */
export function toolAction(tool: Pick<McpTool, 'name' | 'annotations'>): AssistantAction {
	if (tool.name.endsWith('_publish')) return 'publish';
	return tool.annotations.readOnlyHint ? 'read' : 'edit';
}

export const PAGE_SIZE = 50;

export const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true } as const;
export const DRAFT_WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: true } as const;
/** Écriture qui ajoute quelque chose à chaque appel (nouvelle page, nouveau média). */
export const ADDITIVE_WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false } as const;
export const LIVE_WRITE = { readOnlyHint: false, destructiveHint: true, idempotentHint: true } as const;

export function success(payload: Record<string, unknown>): CallToolResult {
	return { content: [{ type: 'text', text: JSON.stringify(payload) }] };
}

/** Réponse accompagnée d'images (captures d'écran), que l'assistant regarde comme une pièce jointe. */
export function successWithImages(
	payload: Record<string, unknown>,
	images: Array<{ data: string; mimeType: string }>,
	structuredContent?: Record<string, unknown>
): CallToolResult {
	return {
		content: [{ type: 'text', text: JSON.stringify(payload) }, ...images.map((image) => ({ type: 'image' as const, data: image.data, mimeType: image.mimeType }))],
		...(structuredContent ? { structuredContent } : {})
	};
}

/** Empreinte courte et stable d'un réglage (menu, styles) pour refuser un écrasement silencieux. */
export function settingsVersion(value: unknown): string {
	const raw = JSON.stringify(value ?? null) ?? 'null';
	let h1 = 0x811c9dc5;
	let h2 = 0x9e3779b9;
	for (let i = 0; i < raw.length; i += 1) {
		const code = raw.charCodeAt(i);
		h1 ^= code;
		h1 = Math.imul(h1, 16777619);
		h2 ^= code;
		h2 = Math.imul(h2, 2246822519);
	}
	return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function failure(message: string): CallToolResult {
	return { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: message }) }] };
}

/** Un refus d'accès, un contenu introuvable ou une écriture périmée devient une erreur d'outil lisible, pas une panne. */
export async function guarded(run: () => Promise<CallToolResult>): Promise<CallToolResult> {
	try {
		return await run();
	} catch (cause) {
		if (isHttpError(cause)) return failure(cause.body.message);
		if (cause instanceof RevisionConflictError) {
			return failure('The draft changed since you read it: someone else edited this page. Call page_get again, reapply your change on the new blocks, then retry with the new revision.');
		}
		if (cause instanceof PostConflictError) {
			return failure('The post changed since you read it. Call post_get again, reapply your change, then retry with the new revision.');
		}
		throw cause;
	}
}

export const eventOf = (caller: McpCaller) => ({
	locals: { user: { id: caller.userId }, assistant: { clientId: caller.clientId, ...(caller.action ? { action: caller.action } : {}) } }
});

export const offsetSchema = z.number().int().min(0).max(1_000_000).default(0).describe('Rows to skip. Pass the previous next_offset.');
export const approvalIdSchema = z.string().optional().describe('The approval_id returned by the first call, once the user accepted on the site.');
/** Adresse d'une page ou d'un article : minuscules, chiffres et tirets. */
export const slugSchema = z
	.string()
	.trim()
	.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Lowercase letters, digits and single hyphens only.')
	.max(120);

export function pageOf<T>(rows: T[], offset: number): { slice: T[]; next_offset: number | null } {
	const slice = rows.slice(offset, offset + PAGE_SIZE);
	const next = offset + slice.length;
	return { slice, next_offset: next < rows.length ? next : null };
}

/**
 * À appeler une fois la mise en ligne (ou la suppression) réussie : rend la réponse de l'outil et laisse une ligne au
 * journal de sécurité du site, qui dit si la personne l'avait acceptée ou avait choisi de laisser
 * faire son assistant. Si la ligne ne peut pas être écrite, la mise en ligne est faite quand même et
 * la réponse le dit, pour que la personne le sache.
 */
export async function liveWriteDone(
	caller: McpCaller,
	info: {
		tool: string;
		siteId: string;
		summary: string;
		/** Ce que le journal doit dire quand ce n'est pas une mise en ligne (une suppression, toujours acceptée par la personne). */
		event?: 'assistant_deleted';
	},
	payload: Record<string, unknown>
): Promise<CallToolResult> {
	const db = getServerD1();
	const journal = securityDb();
	let recorded = false;
	if (db && journal) {
		const free = (await getAutonomy(db, caller.userId, info.siteId)).mode === 'free';
		try {
			await recordSecurityEvent(journal, {
				kind: info.event ?? (free ? 'assistant_published_free' : 'assistant_published'),
				context: caller.context,
				siteId: info.siteId,
				userId: caller.userId,
				email: caller.email,
				detail: { tool: info.tool, summary: info.summary.slice(0, 500) }
			});
			recorded = true;
		} catch (cause) {
			// Une panne du journal ne défait pas ce qui est en ligne ; toute autre erreur remonte.
			if (!(cause instanceof Error)) throw cause;
		}
	}
	return success(recorded ? payload : { ...payload, log_warning: 'This change is online but could not be written to the security log of the site. Tell the user.' });
}

/** Adresse de la page d'accord dans l'administration (adresse courte sur une installation à un seul site). */
function approvalUrl(caller: McpCaller, siteId: string, approvalId: string): string {
	const path = `/app/sites/${siteId}/connect/approve/${approvalId}`;
	return `${caller.origin}${(isSiteInstance() && appSitePathToAdmin(path)) || path}`;
}

/**
 * Un assistant va changer le site en ligne : un point de restauration est pris juste avant (un seul
 * par demi-heure), pour que la personne puisse tout remettre comme avant. Rend `null` : l'outil agit.
 */
async function proceedAfterCheckpoint(caller: McpCaller, siteId: string): Promise<null> {
	await checkpointBefore(siteId, 'ai', caller.userId);
	return null;
}

/**
 * Ce qui change le site en ligne demande l'accord de la personne, donné dans l'administration, sauf
 * si elle a choisi de laisser faire son assistant sur ce site (rend alors `null` tout de suite).
 * Sans `approvalId` : crée la demande et rend son résumé et son lien. Avec un identifiant accepté
 * pour ce compte, cet outil et exactement cette demande : rend `null`, l'outil agit, une seule fois.
 */
export async function awaitingApproval(
	caller: McpCaller,
	input: {
		tool: string;
		siteId: string;
		request: unknown;
		approvalId: string | undefined;
		summary: string;
		details: ApprovalDetails;
		/** Demandé même quand la personne laisse son assistant publier seul : pour ce qui ne se défait pas. */
		always?: boolean;
	}
): Promise<CallToolResult | null> {
	const db = getServerD1();
	if (!db) return failure('The site database is not available: nothing can be put online from here.');
	// La personne a choisi de laisser faire son assistant sur ce site : rien à lui demander.
	if (!input.always && (await getAutonomy(db, caller.userId, input.siteId)).mode === 'free') return proceedAfterCheckpoint(caller, input.siteId);
	const restart = `Call ${input.tool} without approval_id to make a new request.`;

	if (!input.approvalId) {
		const approval = await createApproval(db, { userId: caller.userId, siteId: input.siteId, tool: input.tool, request: input.request, summary: input.summary, details: input.details });
		if (!approval) return failure('Too many requests are waiting for the user. Ask them to accept or refuse the pending ones on the "Connect an AI" screen of the site.');
		return success({
			approval_required: true,
			summary: input.summary,
			approval_id: approval.id,
			approval_url: approvalUrl(caller, input.siteId, approval.id),
			next_step: `Nothing is online yet. Give the user the summary and the approval_url: only they can accept, signed in to the site. Once they tell you it is accepted, call ${input.tool} again with the same arguments and this approval_id.`
		});
	}
	const check = await consumeApproval(db, { id: input.approvalId, userId: caller.userId, tool: input.tool, request: input.request });
	if (check === 'granted') return proceedAfterCheckpoint(caller, input.siteId);
	if (check === 'pending') return failure('The user has not accepted yet. Ask them to open the approval_url and accept, then call again with the same approval_id.');
	if (check === 'denied') return failure(`The user refused this request. Do not retry unless they ask. ${restart}`);
	return failure(`This approval is unknown, expired, already used, or the request changed since it was made. ${restart}`);
}

/** Un outil du catalogue : ce que l'assistant en voit, et ce qu'il fait pour le compte appelant. */
export interface McpTool {
	name: string;
	title: string;
	description: string;
	inputSchema: z.ZodObject;
	annotations: { readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean };
	/** Métadonnées facultatives (ex. lien MCP App `_meta.ui.resourceUri`). */
	_meta?: Record<string, unknown>;
	run: (caller: McpCaller, input: unknown) => Promise<CallToolResult>;
}

export function defineTool<Schema extends z.ZodObject>(
	definition: Omit<McpTool, 'run' | 'inputSchema'> & { inputSchema: Schema },
	run: (caller: McpCaller, input: z.output<Schema>) => Promise<CallToolResult>
): McpTool {
	// L'entrée arrive déjà validée contre ce schéma par le serveur MCP.
	return { ...definition, run: (caller, input) => run(caller, input as z.output<Schema>) };
}
