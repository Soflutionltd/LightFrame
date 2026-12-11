/**
 * LIGHTFRAME — Outils `ExtensionAiTool` de Couche B1 pour le chat IA intégré (`ExtensionAiBar`).
 *
 * Permet à l'assistant IA intégré dans la coque d'une extension (rôle `admin` uniquement) de
 * lister/lire les fichiers autorisés, proposer un patch atomique sur une branche brouillon
 * `ai-draft/*` et vérifier le statut CI / la Preview URL. La mise en production reste un clic
 * humain explicite dans le panneau Code (ou via accord signé en MCP).
 */
import type { ExtensionAiTool } from '#lib/extensions/ai-tools.js';
import {
	ExtensionCodeConfigError,
	getExtensionCodeDraftByBranch,
	listExtensionCodeDrafts,
	normalizeDraftBranchName,
	resolveExtensionCodeRepo,
	upsertExtensionCodeDraft
} from './code-repos.js';
import {
	getExtensionDraftStatus,
	listExtensionRepoFiles,
	proposeExtensionCodePatch,
	readExtensionRepoFile,
	type PatchFileInput
} from './code-bridge.js';
import { getEnvString } from '#lib/server/platform.js';
import { roleAtLeast } from '#lib/utils/site-roles.js';

export function buildExtensionCodeAiTools(extensionKey: string): ExtensionAiTool[] {
	const loadRepo = async (ctx: { d1: Parameters<typeof resolveExtensionCodeRepo>[0]; siteId: string; role: Parameters<typeof roleAtLeast>[0] }) => {
		if (!roleAtLeast(ctx.role, 'admin')) {
			throw new ExtensionCodeConfigError('Admin role required to access extension source code.');
		}
		const secret = getEnvString('BETTER_AUTH_SECRET');
		if (!secret) throw new ExtensionCodeConfigError('Server encryption secret is unavailable.');
		const repo = await resolveExtensionCodeRepo(ctx.d1, ctx.siteId, extensionKey, secret);
		if (!repo) throw new ExtensionCodeConfigError('No GitHub repository is connected for this extension.');
		return repo;
	};

	return [
		{
			definition: {
				name: 'extension_code_list',
				description:
					'List allowlisted TypeScript, Svelte, CSS and JSON source files in this extension repository and recent AI draft branches.',
				inputSchema: {
					type: 'object',
					properties: {
						path_prefix: { type: 'string', description: 'Optional folder prefix filter.' },
						branch: { type: 'string', description: 'Optional branch name (defaults to production branch).' }
					}
				},
				mutating: false
			},
			async execute(args, ctx) {
				try {
					const repo = await loadRepo(ctx);
					const [files, drafts] = await Promise.all([
						listExtensionRepoFiles(repo, {
							branch: typeof args.branch === 'string' ? args.branch : undefined,
							pathPrefix: typeof args.path_prefix === 'string' ? args.path_prefix : undefined
						}),
						listExtensionCodeDrafts(ctx.d1, ctx.siteId, repo.extensionKey, 10)
					]);
					return {
						ok: true,
						data: {
							repo: repo.repoFullName,
							defaultBranch: repo.defaultBranch,
							allowedPaths: repo.allowedPaths,
							files: files.slice(0, 200),
							drafts
						}
					};
				} catch (err) {
					return { ok: false, error: err instanceof Error ? err.message : String(err) };
				}
			}
		},
		{
			definition: {
				name: 'extension_code_read',
				description: 'Read one allowlisted TypeScript, Svelte, CSS or JSON file from this extension repository.',
				inputSchema: {
					type: 'object',
					required: ['path'],
					properties: {
						path: { type: 'string', description: 'Exact repository file path.' },
						branch: { type: 'string', description: 'Optional branch name.' }
					}
				},
				mutating: false
			},
			async execute(args, ctx) {
				try {
					const repo = await loadRepo(ctx);
					const path = typeof args.path === 'string' ? args.path : '';
					const file = await readExtensionRepoFile(repo, path, {
						branch: typeof args.branch === 'string' ? args.branch : undefined
					});
					return { ok: true, data: file };
				} catch (err) {
					return { ok: false, error: err instanceof Error ? err.message : String(err) };
				}
			}
		},
		{
			definition: {
				name: 'extension_code_propose_patch',
				description:
					'Commit edited TypeScript, Svelte or CSS files to an isolated ai-draft/* branch + Pull Request (never directly to production) so CI and Preview URL run automatically.',
				inputSchema: {
					type: 'object',
					required: ['branch_slug', 'summary', 'files'],
					properties: {
						branch_slug: { type: 'string', description: 'Short slug for ai-draft/<slug>.' },
						summary: { type: 'string', description: 'Short summary of the change.' },
						files: {
							type: 'array',
							items: {
								type: 'object',
								required: ['path', 'content'],
								properties: {
									path: { type: 'string' },
									content: { type: ['string', 'null'] }
								}
							}
						}
					}
				},
				mutating: true
			},
			async execute(args, ctx) {
				try {
					const repo = await loadRepo(ctx);
					const branchSlug = typeof args.branch_slug === 'string' ? args.branch_slug : '';
					const summary = typeof args.summary === 'string' ? args.summary : '';
					const rawFiles = Array.isArray(args.files) ? args.files : [];
					const files: PatchFileInput[] = rawFiles
						.filter((item): item is { path: string; content: string | null } => {
							if (!item || typeof item !== 'object') return false;
							const obj = item as { path?: unknown; content?: unknown };
							return typeof obj.path === 'string' && (typeof obj.content === 'string' || obj.content === null);
						})
						.map((item) => ({ path: item.path, content: item.content }));

					const proposed = await proposeExtensionCodePatch(repo, { branchSlug, summary, files });
					const draft = await upsertExtensionCodeDraft(ctx.d1, {
						siteId: ctx.siteId,
						extensionKey: repo.extensionKey,
						branchName: proposed.branchName,
						prNumber: proposed.prNumber,
						prUrl: proposed.prUrl,
						previewUrl: proposed.previewUrl,
						summary,
						status: 'draft',
						baseSha: proposed.baseSha,
						headSha: proposed.headSha,
						createdBy: ctx.userId
					});
					return {
						ok: true,
						data: {
							draftId: draft.id,
							branchName: proposed.branchName,
							prUrl: proposed.prUrl,
							previewUrl: proposed.previewUrl,
							filesChanged: proposed.filesChanged
						},
						refreshHint: 'code-draft'
					};
				} catch (err) {
					return { ok: false, error: err instanceof Error ? err.message : String(err) };
				}
			}
		},
		{
			definition: {
				name: 'extension_code_status',
				description: 'Check CI status (svelte-check, tests, build) and Preview URL for an ai-draft/* branch.',
				inputSchema: {
					type: 'object',
					required: ['branch_name'],
					properties: {
						branch_name: { type: 'string', description: 'Draft branch name (ai-draft/...).' }
					}
				},
				mutating: false
			},
			async execute(args, ctx) {
				try {
					const repo = await loadRepo(ctx);
					const branchName = normalizeDraftBranchName(typeof args.branch_name === 'string' ? args.branch_name : '');
					const draft = await getExtensionCodeDraftByBranch(ctx.d1, ctx.siteId, repo.extensionKey, branchName);
					const status = await getExtensionDraftStatus(repo, branchName, { prNumber: draft?.prNumber ?? null });
					if (draft && status.previewUrl && status.previewUrl !== draft.previewUrl) {
						await upsertExtensionCodeDraft(ctx.d1, {
							id: draft.id,
							siteId: ctx.siteId,
							extensionKey: repo.extensionKey,
							branchName,
							previewUrl: status.previewUrl,
							summary: draft.summary
						});
					}
					return { ok: true, data: status };
				} catch (err) {
					return { ok: false, error: err instanceof Error ? err.message : String(err) };
				}
			}
		}
	];
}
