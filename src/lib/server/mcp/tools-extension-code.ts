/**
 * LIGHTFRAME — Outils MCP de Couche B1 : lecture et édition sécurisée du vrai code TypeScript /
 * Svelte / CSS des extensions du site via branches brouillon GitHub + Preview + accord humain.
 *
 * Garde-fous :
 *  - rôle `admin` minimum sur le site ;
 *  - dépôt de l'extension explicitement relié par un administrateur (jeton chiffré AES-GCM) ;
 *  - liste blanche stricte de dossiers (`allowed_paths`) et d'extensions de fichiers ;
 *  - dépôt cœur LightFrame interdit en dur ;
 *  - publication (`extension_code_publish`) et rollback (`extension_code_rollback`) exigent
 *    TOUJOURS une confirmation humaine signée (`always: true`), même en mode autonome.
 */
import * as z from 'zod';
import { getServerD1 } from '#lib/db/server.js';
import { validateExtensionPackageManifest } from '#lib/extensions/contract.js';
import { activeLinkedScreens, linkedScreenSlug, type LinkedScreen } from '#lib/extensions/linked-screens.js';
import {
	auditExtensionSource,
	checkVersionBump,
	detectPrivilegeEscalation,
	validateReleaseDate
} from '#lib/extensions/security-audit.js';
import {
	ExtensionCodeConfigError,
	getExtensionCodeDraftByBranch,
	getExtensionCodeDraftById,
	listExtensionCodeDrafts,
	normalizeDraftBranchName,
	resolveExtensionCodeRepo,
	upsertExtensionCodeDraft,
	type ResolvedExtensionCodeRepo
} from '#lib/server/extensions/code-repos.js';
import {
	getExtensionDraftStatus,
	listExtensionRepoFiles,
	proposeExtensionCodePatch,
	publishExtensionCodeDraft,
	readExtensionRepoFile,
	rollbackExtensionCodeToSha
} from '#lib/server/extensions/code-bridge.js';
import { getEnvString } from '#lib/server/platform.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import {
	DRAFT_WRITE,
	LIVE_WRITE,
	READ_ONLY,
	approvalIdSchema,
	awaitingApproval,
	defineTool,
	eventOf,
	failure,
	liveWriteDone,
	type McpCaller,
	success
} from './shared.js';

function resolveExtensionKeyAndLabel(
	screens: readonly LinkedScreen[],
	rawIdentifier: string
): { extensionKey: string; label: string; screen?: LinkedScreen } {
	const needle = rawIdentifier.trim().toLowerCase();
	for (const screen of screens) {
		const slug = linkedScreenSlug(screen, screens).toLowerCase();
		const extId = screen.extensionId?.toLowerCase() ?? '';
		if (needle === extId || needle === slug || needle === screen.path.toLowerCase()) {
			return { extensionKey: screen.extensionId ?? slug, label: screen.label, screen };
		}
	}
	return { extensionKey: needle, label: rawIdentifier.trim() };
}

async function resolveConfiguredRepo(
	caller: McpCaller,
	siteId: string,
	extensionId: string
): Promise<
	| {
			ok: true;
			repo: ResolvedExtensionCodeRepo;
			label: string;
			screen?: LinkedScreen;
			d1: NonNullable<ReturnType<typeof getServerD1>>;
	  }
	| { ok: false; message: string }
> {
	const { site } = await requireSiteAccess(eventOf(caller), siteId, 'admin');
	const d1 = getServerD1();
	if (!d1) return { ok: false, message: 'The site database is not available.' };
	const secret = getEnvString('BETTER_AUTH_SECRET');
	if (!secret) return { ok: false, message: 'Server encryption secret is not configured.' };

	const activeScreens = activeLinkedScreens(site.linked_screens);
	const resolved = resolveExtensionKeyAndLabel(activeScreens, extensionId);

	// Tente d'abord la clé canonique, puis le slug si différent
	let repo = await resolveExtensionCodeRepo(d1, site.id, resolved.extensionKey, secret);
	if (!repo && resolved.extensionKey !== extensionId.trim().toLowerCase()) {
		repo = await resolveExtensionCodeRepo(d1, site.id, extensionId, secret);
	}
	if (!repo) {
		return {
			ok: false,
			message: `No GitHub code repository is connected for extension "${extensionId}". An administrator can connect one in the extension's Code settings inside LightFrame.`
		};
	}
	return { ok: true, repo, label: resolved.label, screen: resolved.screen, d1 };
}

function handleCodeError(err: unknown): ReturnType<typeof failure> {
	if (err instanceof ExtensionCodeConfigError) return failure(err.message);
	return failure(err instanceof Error ? err.message : String(err));
}

const extensionCodeList = defineTool(
	{
		name: 'extension_code_list',
		title: 'List editable source files of an extension',
		description:
			'Lists all allowed TypeScript, Svelte, CSS, HTML and JSON source files in the GitHub repository connected to an extension (strictly scoped to its allowlisted folders). Needs admin role.',
		inputSchema: z.object({
			site_id: z.string().describe('Site id from site_overview.'),
			extension_id: z.string().trim().min(1).max(80).describe('Extension id or slug from extensions_list.'),
			path_prefix: z.string().trim().max(200).optional().describe('Optional folder prefix to filter files (e.g. "apps/web/src/lib/components/").'),
			branch: z.string().trim().max(120).optional().describe('Optional branch name (defaults to the production branch, or pass an ai-draft/* branch).')
		}),
		annotations: READ_ONLY
	},
	async (caller, input) => {
		const ctx = await resolveConfiguredRepo(caller, input.site_id, input.extension_id);
		if (!ctx.ok) return failure(ctx.message);
		try {
			const [files, drafts] = await Promise.all([
				listExtensionRepoFiles(ctx.repo, { branch: input.branch, pathPrefix: input.path_prefix }),
				listExtensionCodeDrafts(ctx.d1, input.site_id, ctx.repo.extensionKey, 10)
			]);
			return success({
				conclusion: `${files.length} editable source file(s) in ${ctx.repo.repoFullName} (${input.branch || ctx.repo.defaultBranch}).`,
				repo: ctx.repo.repoFullName,
				default_branch: ctx.repo.defaultBranch,
				allowed_paths: ctx.repo.allowedPaths,
				files: files.slice(0, 250),
				truncated: files.length > 250,
				recent_drafts: drafts.map((d) => ({
					draft_id: d.id,
					branch_name: d.branchName,
					status: d.status,
					pr_url: d.prUrl,
					preview_url: d.previewUrl,
					summary: d.summary,
					updated_at: d.updatedAt
				}))
			});
		} catch (err) {
			return handleCodeError(err);
		}
	}
);

const extensionCodeRead = defineTool(
	{
		name: 'extension_code_read',
		title: 'Read a source file of an extension',
		description:
			'Reads the UTF-8 contents of one allowlisted TypeScript, Svelte, CSS or JSON source file in the extension repository. Always read the latest version of a file before proposing a patch. Needs admin role.',
		inputSchema: z.object({
			site_id: z.string().describe('Site id from site_overview.'),
			extension_id: z.string().trim().min(1).max(80).describe('Extension id or slug from extensions_list.'),
			path: z.string().trim().min(1).max(300).describe('Exact repository path returned by extension_code_list.'),
			branch: z.string().trim().max(120).optional().describe('Optional branch name (defaults to the production branch).')
		}),
		annotations: READ_ONLY
	},
	async (caller, input) => {
		const ctx = await resolveConfiguredRepo(caller, input.site_id, input.extension_id);
		if (!ctx.ok) return failure(ctx.message);
		try {
			const file = await readExtensionRepoFile(ctx.repo, input.path, { branch: input.branch });
			return success({
				conclusion: `Read ${file.path} (${file.size} bytes).`,
				path: file.path,
				sha: file.sha,
				size: file.size,
				content: file.content
			});
		} catch (err) {
			return handleCodeError(err);
		}
	}
);

const extensionCodeProposePatch = defineTool(
	{
		name: 'extension_code_propose_patch',
		title: 'Propose a code draft patch for an extension',
		description:
			'Commits one or more edited TypeScript, Svelte, CSS or JSON files to an isolated draft branch (ai-draft/*) and opens/updates its Pull Request so CI (svelte-check, tests) and a Cloudflare Preview build run automatically. Never modifies production directly. Needs admin role.',
		inputSchema: z.object({
			site_id: z.string().describe('Site id from site_overview.'),
			extension_id: z.string().trim().min(1).max(80).describe('Extension id or slug from extensions_list.'),
			branch_slug: z
				.string()
				.trim()
				.min(2)
				.max(60)
				.describe('Short slug for the draft branch (e.g. "loading-animation"). Automatically prefixed with "ai-draft/".'),
			summary: z.string().trim().min(3).max(200).describe('Short description of what changed.'),
			files: z
				.array(
					z.object({
						path: z.string().trim().min(1).max(300).describe('Allowlisted repository file path.'),
						content: z.string().nullable().describe('Full new UTF-8 content of the file, or null to delete it.')
					})
				)
				.min(1)
				.max(15)
				.describe('Files to create, update, or delete atomically in one draft commit.')
		}),
		annotations: DRAFT_WRITE
	},
	async (caller, input) => {
		const ctx = await resolveConfiguredRepo(caller, input.site_id, input.extension_id);
		if (!ctx.ok) return failure(ctx.message);

		// 1. Security scan: block hardcoded secrets and dynamic code execution before creating any branch.
		const audit = auditExtensionSource(
			input.files
				.filter((file): file is { path: string; content: string } => typeof file.content === 'string')
				.map((file) => ({ path: file.path, content: file.content }))
		);
		if (!audit.ok) {
			const details = audit.findings.map((finding) => `${finding.path}: ${finding.detail}`).join(' ');
			return failure(`Patch rejected by extension security audit: ${details}`);
		}

		// 2. Manifest guard: enforce valid contract, non-future date, strict version bump, and major bump on permission escalation.
		for (const file of input.files) {
			if (typeof file.content !== 'string') continue;
			if (!/(?:^|\/)lightframe\.extension\.json$/i.test(file.path)) continue;
			let parsedRaw: unknown;
			try {
				parsedRaw = JSON.parse(file.content);
			} catch {
				return failure(`${file.path} is not valid JSON.`);
			}
			let manifest;
			try {
				manifest = validateExtensionPackageManifest(parsedRaw);
			} catch (err) {
				return failure(`${file.path} failed manifest validation: ${err instanceof Error ? err.message : String(err)}`);
			}
			if (manifest.updatedAt !== undefined) {
				const dateCheck = validateReleaseDate(manifest.updatedAt);
				if (!dateCheck.ok) {
					return failure(
						`${file.path}: updatedAt ("${manifest.updatedAt}") is ${dateCheck.reason === 'future' ? 'in the future' : 'invalid'}. Use the real UTC release timestamp.`
					);
				}
			}
			if (ctx.screen?.version) {
				const escalation = detectPrivilegeEscalation(
					{
						permissions: ctx.screen.approvedPermissions,
						publicRoutes: ctx.screen.publicRoutes,
						aiToolsEndpoints: [
							...(ctx.screen.aiToolsEndpoint ? [ctx.screen.aiToolsEndpoint] : []),
							...(ctx.screen.sections ?? [])
								.map((section) => section.aiToolsEndpoint)
								.filter((ep): ep is string => Boolean(ep))
						]
					},
					manifest
				);
				const bump = checkVersionBump(ctx.screen.version, manifest.version, {
					requireMajor: escalation.requiresMajorBump
				});
				if (!bump.ok) {
					return failure(`${file.path}: ${bump.message}`);
				}
			}
		}

		try {
			const proposed = await proposeExtensionCodePatch(ctx.repo, {
				branchSlug: input.branch_slug,
				files: input.files,
				summary: input.summary
			});
			const draft = await upsertExtensionCodeDraft(ctx.d1, {
				siteId: input.site_id,
				extensionKey: ctx.repo.extensionKey,
				branchName: proposed.branchName,
				prNumber: proposed.prNumber,
				prUrl: proposed.prUrl,
				previewUrl: proposed.previewUrl,
				summary: input.summary,
				status: 'draft',
				baseSha: proposed.baseSha,
				headSha: proposed.headSha,
				createdBy: caller.userId
			});
			return success({
				conclusion: `Draft branch "${proposed.branchName}" updated with ${proposed.filesChanged.length} file(s). Production is untouched. Call extension_code_status to check CI/typecheck and get the live Preview URL.`,
				draft_id: draft.id,
				branch_name: proposed.branchName,
				pr_number: proposed.prNumber,
				pr_url: proposed.prUrl,
				preview_url: proposed.previewUrl,
				files_changed: proposed.filesChanged
			});
		} catch (err) {
			return handleCodeError(err);
		}
	}
);

const extensionCodeStatus = defineTool(
	{
		name: 'extension_code_status',
		title: 'Check CI build status and Preview URL of an extension code draft',
		description:
			'Returns CI check runs (svelte-check, tests, build), any failure output so you can fix errors yourself, and the isolated Preview URL for an ai-draft/* branch. Needs admin role.',
		inputSchema: z.object({
			site_id: z.string().describe('Site id from site_overview.'),
			extension_id: z.string().trim().min(1).max(80).describe('Extension id or slug from extensions_list.'),
			branch_name: z.string().trim().min(2).max(100).describe('Draft branch name returned by extension_code_propose_patch.')
		}),
		annotations: READ_ONLY
	},
	async (caller, input) => {
		const ctx = await resolveConfiguredRepo(caller, input.site_id, input.extension_id);
		if (!ctx.ok) return failure(ctx.message);
		try {
			const normalizedBranch = normalizeDraftBranchName(input.branch_name);
			const draft = await getExtensionCodeDraftByBranch(ctx.d1, input.site_id, ctx.repo.extensionKey, normalizedBranch);
			const status = await getExtensionDraftStatus(ctx.repo, normalizedBranch, { prNumber: draft?.prNumber ?? null });
			if (draft && status.previewUrl && status.previewUrl !== draft.previewUrl) {
				await upsertExtensionCodeDraft(ctx.d1, {
					id: draft.id,
					siteId: input.site_id,
					extensionKey: ctx.repo.extensionKey,
					branchName: normalizedBranch,
					previewUrl: status.previewUrl,
					summary: draft.summary
				});
			}
			return success({
				conclusion:
					status.overall === 'success'
						? `All CI checks passed for "${normalizedBranch}".${status.previewUrl ? ` Preview URL: ${status.previewUrl}` : ''}`
						: status.overall === 'failure'
							? `One or more checks failed on "${normalizedBranch}". Inspect failed checks, fix the code with extension_code_propose_patch, and recheck.`
							: `Build status for "${normalizedBranch}" is "${status.overall}".`,
				branch_name: normalizedBranch,
				overall: status.overall,
				preview_url: status.previewUrl ?? draft?.previewUrl ?? null,
				pr_url: draft?.prUrl ?? null,
				checks: status.checks
			});
		} catch (err) {
			return handleCodeError(err);
		}
	}
);

const extensionCodePublish = defineTool(
	{
		name: 'extension_code_publish',
		title: 'Publish an extension code draft to production',
		description:
			'Merges a verified ai-draft/* Pull Request into the extension production branch so it deploys live. ALWAYS requires explicit human approval signed in on LightFrame (even in autonomous mode): the first call returns an approval_url with links to the Preview URL and code diff.',
		inputSchema: z.object({
			site_id: z.string().describe('Site id from site_overview.'),
			extension_id: z.string().trim().min(1).max(80).describe('Extension id or slug from extensions_list.'),
			branch_name: z.string().trim().min(2).max(100).describe('Draft branch name to publish.'),
			approval_id: approvalIdSchema
		}),
		annotations: LIVE_WRITE
	},
	async (caller, input) => {
		const ctx = await resolveConfiguredRepo(caller, input.site_id, input.extension_id);
		if (!ctx.ok) return failure(ctx.message);
		try {
			const normalizedBranch = normalizeDraftBranchName(input.branch_name);
			const draft = await getExtensionCodeDraftByBranch(ctx.d1, input.site_id, ctx.repo.extensionKey, normalizedBranch);
			if (!draft || !draft.prNumber) {
				return failure(`No open draft Pull Request found for branch "${normalizedBranch}". Call extension_code_propose_patch first.`);
			}
			const status = await getExtensionDraftStatus(ctx.repo, normalizedBranch, { prNumber: draft.prNumber });
			if (status.overall === 'failure') {
				return failure(`Cannot publish "${normalizedBranch}" while CI checks are failing. Fix the failing checks first.`);
			}
			const previewUrl = status.previewUrl ?? draft.previewUrl;
			const summary = `Publish code draft "${normalizedBranch}" (${draft.summary}) to ${ctx.repo.repoFullName} (${ctx.repo.defaultBranch}).`;
			const pending = await awaitingApproval(caller, {
				tool: 'extension_code_publish',
				siteId: input.site_id,
				request: {
					site_id: input.site_id,
					extension_id: ctx.repo.extensionKey,
					branch_name: normalizedBranch,
					pr_number: draft.prNumber,
					head_sha: draft.headSha
				},
				approvalId: input.approval_id,
				summary,
				details: {
					kind: 'extension_code_publish',
					extensionName: ctx.label,
					branchName: normalizedBranch,
					prUrl: draft.prUrl,
					previewUrl,
					summary: draft.summary
				},
				// La publication de code TypeScript/Svelte demande toujours un accord humain explicite.
				always: true
			});
			if (pending) return pending;

			const merged = await publishExtensionCodeDraft(ctx.repo, {
				prNumber: draft.prNumber,
				commitTitle: draft.summary || `Publish ${normalizedBranch}`
			});
			await upsertExtensionCodeDraft(ctx.d1, {
				id: draft.id,
				siteId: input.site_id,
				extensionKey: ctx.repo.extensionKey,
				branchName: normalizedBranch,
				previewUrl,
				summary: draft.summary,
				status: 'published',
				mergeCommitSha: merged.mergeCommitSha
			});

			return liveWriteDone(
				caller,
				{
					tool: 'extension_code_publish',
					siteId: input.site_id,
					summary
				},
				{
					conclusion: `Draft "${normalizedBranch}" has been merged into ${ctx.repo.defaultBranch} (commit ${merged.mergeCommitSha.slice(0, 7)}). Production deployment has started.`,
					draft_id: draft.id,
					merge_commit_sha: merged.mergeCommitSha,
					rollback_base_sha: draft.baseSha
				}
			);
		} catch (err) {
			return handleCodeError(err);
		}
	}
);

const extensionCodeRollback = defineTool(
	{
		name: 'extension_code_rollback',
		title: 'Roll back an extension to its previous code version',
		description:
			'Restores the extension production branch to the exact commit recorded before a published AI draft. ALWAYS requires explicit human approval signed in on LightFrame.',
		inputSchema: z.object({
			site_id: z.string().describe('Site id from site_overview.'),
			extension_id: z.string().trim().min(1).max(80).describe('Extension id or slug from extensions_list.'),
			draft_id: z.string().trim().min(1).max(80).describe('Published draft_id to roll back (from extension_code_list).'),
			approval_id: approvalIdSchema
		}),
		annotations: LIVE_WRITE
	},
	async (caller, input) => {
		const ctx = await resolveConfiguredRepo(caller, input.site_id, input.extension_id);
		if (!ctx.ok) return failure(ctx.message);
		try {
			const draft = await getExtensionCodeDraftById(ctx.d1, input.site_id, ctx.repo.extensionKey, input.draft_id);
			if (!draft || !draft.baseSha) {
				return failure(`Draft "${input.draft_id}" not found or has no recorded pre-publish commit SHA.`);
			}
			const summary = `Roll back ${ctx.repo.repoFullName} (${ctx.repo.defaultBranch}) to commit ${draft.baseSha.slice(0, 7)} (before "${draft.branchName}").`;
			const pending = await awaitingApproval(caller, {
				tool: 'extension_code_rollback',
				siteId: input.site_id,
				request: {
					site_id: input.site_id,
					extension_id: ctx.repo.extensionKey,
					draft_id: draft.id,
					target_sha: draft.baseSha
				},
				approvalId: input.approval_id,
				summary,
				details: {
					kind: 'extension_code_rollback',
					extensionName: ctx.label,
					targetSha: draft.baseSha,
					summary
				},
				always: true
			});
			if (pending) return pending;

			const restored = await rollbackExtensionCodeToSha(ctx.repo, {
				targetSha: draft.baseSha,
				reason: `rollback ${draft.branchName}`
			});
			await upsertExtensionCodeDraft(ctx.d1, {
				id: draft.id,
				siteId: input.site_id,
				extensionKey: ctx.repo.extensionKey,
				branchName: draft.branchName,
				summary: draft.summary,
				status: 'reverted'
			});

			return liveWriteDone(
				caller,
				{
					tool: 'extension_code_rollback',
					siteId: input.site_id,
					summary
				},
				{
					conclusion: `Rolled back ${ctx.repo.repoFullName} to pre-draft state ${draft.baseSha.slice(0, 7)} via commit ${restored.commitSha.slice(0, 7)}.`,
					commit_sha: restored.commitSha,
					restored_from_sha: restored.restoredFromSha
				}
			);
		} catch (err) {
			return handleCodeError(err);
		}
	}
);

export const extensionCodeTools = [
	extensionCodeList,
	extensionCodeRead,
	extensionCodeProposePatch,
	extensionCodeStatus,
	extensionCodePublish,
	extensionCodeRollback
];
