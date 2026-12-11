/**
 * LIGHTFRAME — Pont GitHub API pour l'édition de code d'extension par l'IA (Couche B1).
 *
 * 100 % Web API standard (`fetch`), zéro dépendance npm, portable Cloudflare Workers + Node/VPS.
 * - Lecture/listage strictement filtrés par `isAllowedExtensionCodePath`.
 * - Écritures toujours sur une branche brouillon `ai-draft/*` + Pull Request (jamais directement en prod).
 * - Suivi CI (`svelte-check`, tests, Workers Builds) et extraction de la Preview URL.
 * - Publication (squash merge) et rollback (restauration atomique du tree `base_sha` précédent).
 */
import {
	ExtensionCodeConfigError,
	isAllowedExtensionCodePath,
	normalizeDraftBranchName,
	renderPreviewUrl,
	type ResolvedExtensionCodeRepo
} from './code-repos.js';

const GITHUB_API = 'https://api.github.com';
const MAX_FILE_READ_BYTES = 256 * 1024;
const MAX_PATCH_FILES = 15;
const MAX_PATCH_FILE_BYTES = 256 * 1024;

export interface RepoFileEntry {
	path: string;
	size: number;
	sha: string;
}

export interface RepoFileContent {
	path: string;
	sha: string;
	size: number;
	content: string;
}

export interface PatchFileInput {
	path: string;
	/** Nouveau contenu UTF-8 du fichier, ou `null` pour supprimer le fichier. */
	content: string | null;
}

export interface ProposedPatchResult {
	branchName: string;
	baseSha: string;
	headSha: string;
	prNumber: number;
	prUrl: string;
	previewUrl: string | null;
	filesChanged: string[];
}

export interface DraftCheckRun {
	name: string;
	status: string;
	conclusion: string | null;
	detailsUrl: string | null;
	summary: string | null;
}

export interface DraftBuildStatus {
	branchName: string;
	overall: 'pending' | 'success' | 'failure' | 'unknown';
	previewUrl: string | null;
	checks: DraftCheckRun[];
}

export interface PublishDraftResult {
	merged: boolean;
	mergeCommitSha: string;
	message: string;
}

export interface RollbackResult {
	commitSha: string;
	restoredFromSha: string;
}

function encodeGitPath(path: string): string {
	return path.split('/').map(encodeURIComponent).join('/');
}

function decodeBase64Utf8(base64: string): string {
	const cleaned = base64.replace(/\s+/g, '');
	const binary = atob(cleaned);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i += 1) {
		bytes[i] = binary.charCodeAt(i);
	}
	return new TextDecoder().decode(bytes);
}

async function githubRequest<T>(
	repo: Pick<ResolvedExtensionCodeRepo, 'token'>,
	path: string,
	options: { method?: string; body?: unknown; fetcher?: typeof fetch } = {}
): Promise<T> {
	const fetcher = options.fetcher ?? fetch;
	const res = await fetcher(`${GITHUB_API}${path}`, {
		method: options.method ?? 'GET',
		headers: {
			accept: 'application/vnd.github+json',
			authorization: `Bearer ${repo.token}`,
			'user-agent': 'LightFrame-Extension-Code-Bridge/1.0',
			'x-github-api-version': '2022-11-28',
			...(options.body !== undefined ? { 'content-type': 'application/json' } : {})
		},
		...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {})
	});

	if (!res.ok) {
		const raw = await res.text().catch(() => '');
		let detail = raw.slice(0, 200);
		try {
			const parsed = JSON.parse(raw) as { message?: string };
			if (parsed.message) detail = parsed.message;
		} catch {
			// Keep raw slice
		}
		throw new ExtensionCodeConfigError(`GitHub API HTTP ${res.status}: ${detail}`);
	}

	if (res.status === 204) return undefined as T;
	return (await res.json()) as T;
}

async function getRefSha(
	repo: ResolvedExtensionCodeRepo,
	branchName: string,
	fetcher?: typeof fetch
): Promise<string | null> {
	const fetcherFn = fetcher ?? fetch;
	const res = await fetcherFn(
		`${GITHUB_API}/repos/${repo.repoFullName}/git/ref/heads/${encodeGitPath(branchName)}`,
		{
			method: 'GET',
			headers: {
				accept: 'application/vnd.github+json',
				authorization: `Bearer ${repo.token}`,
				'user-agent': 'LightFrame-Extension-Code-Bridge/1.0',
				'x-github-api-version': '2022-11-28'
			}
		}
	);
	if (res.status === 404) return null;
	if (!res.ok) {
		throw new ExtensionCodeConfigError(`Impossible de lire la branche « ${branchName} » (HTTP ${res.status}).`);
	}
	const data = (await res.json()) as { object?: { sha?: string } };
	return data.object?.sha ?? null;
}

/** Liste les fichiers autorisés du dépôt de l'extension. */
export async function listExtensionRepoFiles(
	repo: ResolvedExtensionCodeRepo,
	options: { branch?: string; pathPrefix?: string; fetcher?: typeof fetch } = {}
): Promise<RepoFileEntry[]> {
	const ref = options.branch?.trim() || repo.defaultBranch;
	const tree = await githubRequest<{
		tree?: Array<{ path?: string; type?: string; size?: number; sha?: string }>;
	}>(repo, `/repos/${repo.repoFullName}/git/trees/${encodeURIComponent(ref)}?recursive=1`, {
		fetcher: options.fetcher
	});

	const prefix = options.pathPrefix?.trim().replace(/^\/+/, '') ?? '';
	const files: RepoFileEntry[] = [];
	for (const entry of tree.tree ?? []) {
		if (entry.type !== 'blob' || !entry.path || !entry.sha) continue;
		if (!isAllowedExtensionCodePath(entry.path, repo.allowedPaths)) continue;
		if (prefix && !entry.path.startsWith(prefix)) continue;
		files.push({
			path: entry.path,
			size: entry.size ?? 0,
			sha: entry.sha
		});
	}
	return files.sort((a, b) => a.path.localeCompare(b.path));
}

/** Lit le contenu UTF-8 d'un fichier autorisé du dépôt de l'extension. */
export async function readExtensionRepoFile(
	repo: ResolvedExtensionCodeRepo,
	filePath: string,
	options: { branch?: string; fetcher?: typeof fetch } = {}
): Promise<RepoFileContent> {
	const cleaned = filePath.trim().replace(/^\/+/, '');
	if (!isAllowedExtensionCodePath(cleaned, repo.allowedPaths)) {
		throw new ExtensionCodeConfigError(`Fichier hors liste blanche autorisée : ${cleaned}`);
	}
	const ref = options.branch?.trim() || repo.defaultBranch;
	const data = await githubRequest<{
		type?: string;
		size?: number;
		sha?: string;
		encoding?: string;
		content?: string;
	}>(repo, `/repos/${repo.repoFullName}/contents/${encodeGitPath(cleaned)}?ref=${encodeURIComponent(ref)}`, {
		fetcher: options.fetcher
	});

	if (data.type !== 'file' || !data.sha) {
		throw new ExtensionCodeConfigError(`« ${cleaned} » n’est pas un fichier lisible.`);
	}
	if ((data.size ?? 0) > MAX_FILE_READ_BYTES) {
		throw new ExtensionCodeConfigError(`Fichier trop volumineux (> ${Math.round(MAX_FILE_READ_BYTES / 1024)} Ko).`);
	}
	const content =
		data.encoding === 'base64' && typeof data.content === 'string'
			? decodeBase64Utf8(data.content)
			: typeof data.content === 'string'
				? data.content
				: '';

	return {
		path: cleaned,
		sha: data.sha,
		size: data.size ?? content.length,
		content
	};
}

/** Crée ou met à jour une branche brouillon `ai-draft/*` avec un commit atomique + Pull Request. */
export async function proposeExtensionCodePatch(
	repo: ResolvedExtensionCodeRepo,
	input: {
		branchSlug: string;
		files: readonly PatchFileInput[];
		summary: string;
		prBody?: string;
	},
	options: { fetcher?: typeof fetch } = {}
): Promise<ProposedPatchResult> {
	if (input.files.length === 0 || input.files.length > MAX_PATCH_FILES) {
		throw new ExtensionCodeConfigError(`Un patch doit modifier entre 1 et ${MAX_PATCH_FILES} fichiers.`);
	}

	const normalizedFiles: PatchFileInput[] = [];
	const seenPaths = new Set<string>();
	for (const file of input.files) {
		const cleaned = file.path.trim().replace(/^\/+/, '');
		if (!isAllowedExtensionCodePath(cleaned, repo.allowedPaths)) {
			throw new ExtensionCodeConfigError(`Écriture interdite sur ce chemin : ${cleaned}`);
		}
		if (seenPaths.has(cleaned)) {
			throw new ExtensionCodeConfigError(`Fichier en double dans le patch : ${cleaned}`);
		}
		if (file.content !== null && new TextEncoder().encode(file.content).length > MAX_PATCH_FILE_BYTES) {
			throw new ExtensionCodeConfigError(`Contenu trop volumineux pour ${cleaned} (max 256 Ko).`);
		}
		seenPaths.add(cleaned);
		normalizedFiles.push({ path: cleaned, content: file.content });
	}

	const branchName = normalizeDraftBranchName(input.branchSlug);
	const defaultSha = await getRefSha(repo, repo.defaultBranch, options.fetcher);
	if (!defaultSha) {
		throw new ExtensionCodeConfigError(`Branche par défaut « ${repo.defaultBranch} » introuvable sur ${repo.repoFullName}.`);
	}

	const existingBranchSha = await getRefSha(repo, branchName, options.fetcher);
	const parentSha = existingBranchSha ?? defaultSha;

	const parentCommit = await githubRequest<{ tree: { sha: string } }>(
		repo,
		`/repos/${repo.repoFullName}/git/commits/${parentSha}`,
		{ fetcher: options.fetcher }
	);

	// Crée un blob pour chaque fichier écrit (ou marque `sha: null` pour une suppression)
	const treeEntries: Array<{ path: string; mode: '100644'; type: 'blob'; sha: string | null }> = [];
	for (const file of normalizedFiles) {
		if (file.content === null) {
			treeEntries.push({ path: file.path, mode: '100644', type: 'blob', sha: null });
		} else {
			const blob = await githubRequest<{ sha: string }>(repo, `/repos/${repo.repoFullName}/git/blobs`, {
				method: 'POST',
				body: { content: file.content, encoding: 'utf-8' },
				fetcher: options.fetcher
			});
			treeEntries.push({ path: file.path, mode: '100644', type: 'blob', sha: blob.sha });
		}
	}

	const newTree = await githubRequest<{ sha: string }>(repo, `/repos/${repo.repoFullName}/git/trees`, {
		method: 'POST',
		body: { base_tree: parentCommit.tree.sha, tree: treeEntries },
		fetcher: options.fetcher
	});

	const commitMessage = input.summary.trim().slice(0, 120) || `ai-draft: update ${normalizedFiles.length} file(s)`;
	const newCommit = await githubRequest<{ sha: string }>(repo, `/repos/${repo.repoFullName}/git/commits`, {
		method: 'POST',
		body: {
			message: commitMessage,
			tree: newTree.sha,
			parents: [parentSha]
		},
		fetcher: options.fetcher
	});

	if (existingBranchSha) {
		await githubRequest(repo, `/repos/${repo.repoFullName}/git/refs/heads/${encodeGitPath(branchName)}`, {
			method: 'PATCH',
			body: { sha: newCommit.sha, force: false },
			fetcher: options.fetcher
		});
	} else {
		await githubRequest(repo, `/repos/${repo.repoFullName}/git/refs`, {
			method: 'POST',
			body: { ref: `refs/heads/${branchName}`, sha: newCommit.sha },
			fetcher: options.fetcher
		});
	}

	// Cherche une PR ouverte existante pour cette branche, sinon en ouvre une
	const owner = repo.repoFullName.split('/')[0] ?? '';
	const openPrs = await githubRequest<Array<{ number: number; html_url: string }>>(
		repo,
		`/repos/${repo.repoFullName}/pulls?state=open&head=${encodeURIComponent(`${owner}:${branchName}`)}&base=${encodeURIComponent(repo.defaultBranch)}`,
		{ fetcher: options.fetcher }
	);

	let prNumber: number;
	let prUrl: string;
	if (openPrs.length > 0 && openPrs[0]) {
		prNumber = openPrs[0].number;
		prUrl = openPrs[0].html_url;
	} else {
		const created = await githubRequest<{ number: number; html_url: string }>(
			repo,
			`/repos/${repo.repoFullName}/pulls`,
			{
				method: 'POST',
				body: {
					title: `[AI Draft] ${commitMessage}`,
					head: branchName,
					base: repo.defaultBranch,
					body:
						input.prBody ||
						`Brouillon proposé par l'assistant IA via LightFrame.\n\nFichiers modifiés :\n${normalizedFiles.map((f) => `- \`${f.path}\``).join('\n')}`
				},
				fetcher: options.fetcher
			}
		);
		prNumber = created.number;
		prUrl = created.html_url;
	}

	return {
		branchName,
		baseSha: defaultSha,
		headSha: newCommit.sha,
		prNumber,
		prUrl,
		previewUrl: renderPreviewUrl(repo.previewUrlTemplate, branchName),
		filesChanged: normalizedFiles.map((f) => f.path)
	};
}

function extractPreviewUrlFromText(text: string): string | null {
	const match = text.match(/https:\/\/[a-z0-9.-]+\.(?:workers\.dev|pages\.dev)(?:\/[^\s)"'<]*)?/i);
	return match ? match[0] : null;
}

/** Récupère l'état CI (`svelte-check`, tests, Workers Builds) et la Preview URL d'une branche brouillon. */
export async function getExtensionDraftStatus(
	repo: ResolvedExtensionCodeRepo,
	branchName: string,
	options: { prNumber?: number | null; fetcher?: typeof fetch } = {}
): Promise<DraftBuildStatus> {
	const normalizedBranch = normalizeDraftBranchName(branchName);
	const checksRes = await githubRequest<{
		check_runs?: Array<{
			name?: string;
			status?: string;
			conclusion?: string | null;
			details_url?: string | null;
			output?: { title?: string | null; summary?: string | null };
		}>;
	}>(repo, `/repos/${repo.repoFullName}/commits/${encodeURIComponent(normalizedBranch)}/check-runs`, {
		fetcher: options.fetcher
	});

	const checks: DraftCheckRun[] = (checksRes.check_runs ?? []).map((run) => ({
		name: run.name || 'check',
		status: run.status || 'unknown',
		conclusion: run.conclusion ?? null,
		detailsUrl: run.details_url ?? null,
		summary: run.output?.summary?.slice(0, 800) ?? run.output?.title ?? null
	}));

	let previewUrl = renderPreviewUrl(repo.previewUrlTemplate, normalizedBranch);
	for (const check of checks) {
		if (!previewUrl && check.summary) {
			previewUrl = extractPreviewUrlFromText(check.summary);
		}
		if (!previewUrl && check.detailsUrl && /\.(workers|pages)\.dev/i.test(check.detailsUrl)) {
			previewUrl = check.detailsUrl;
		}
	}

	if (!previewUrl && options.prNumber) {
		try {
			const comments = await githubRequest<Array<{ body?: string }>>(
				repo,
				`/repos/${repo.repoFullName}/issues/${options.prNumber}/comments?per_page=15`,
				{ fetcher: options.fetcher }
			);
			for (let i = comments.length - 1; i >= 0; i -= 1) {
				const found = extractPreviewUrlFromText(comments[i]?.body ?? '');
				if (found) {
					previewUrl = found;
					break;
				}
			}
		} catch {
			// Best-effort preview discovery from PR comments
		}
	}

	let overall: DraftBuildStatus['overall'] = 'unknown';
	if (checks.length > 0) {
		if (checks.some((c) => c.conclusion === 'failure' || c.conclusion === 'timed_out' || c.conclusion === 'cancelled')) {
			overall = 'failure';
		} else if (checks.some((c) => c.status !== 'completed')) {
			overall = 'pending';
		} else if (checks.every((c) => c.conclusion === 'success' || c.conclusion === 'neutral' || c.conclusion === 'skipped')) {
			overall = 'success';
		}
	}

	return {
		branchName: normalizedBranch,
		overall,
		previewUrl,
		checks
	};
}

/** Fusionne la Pull Request d'un brouillon validé dans `defaultBranch` (déclenche le déploiement prod). */
export async function publishExtensionCodeDraft(
	repo: ResolvedExtensionCodeRepo,
	input: { prNumber: number; commitTitle: string },
	options: { fetcher?: typeof fetch } = {}
): Promise<PublishDraftResult> {
	const merged = await githubRequest<{ merged?: boolean; sha?: string; message?: string }>(
		repo,
		`/repos/${repo.repoFullName}/pulls/${input.prNumber}/merge`,
		{
			method: 'PUT',
			body: {
				merge_method: 'squash',
				commit_title: input.commitTitle.slice(0, 120)
			},
			fetcher: options.fetcher
		}
	);
	if (!merged.merged || !merged.sha) {
		throw new ExtensionCodeConfigError(merged.message || 'La fusion de la Pull Request a échoué.');
	}
	return {
		merged: true,
		mergeCommitSha: merged.sha,
		message: merged.message || 'Pull Request merged.'
	};
}

/** Restaure l'arbre exact d'un commit précédent (`targetSha`) sur `defaultBranch` via un nouveau commit propre. */
export async function rollbackExtensionCodeToSha(
	repo: ResolvedExtensionCodeRepo,
	input: { targetSha: string; reason: string },
	options: { fetcher?: typeof fetch } = {}
): Promise<RollbackResult> {
	if (!/^[a-f0-9]{7,40}$/i.test(input.targetSha)) {
		throw new ExtensionCodeConfigError('Identifiant de commit cible invalide pour le rollback.');
	}

	const currentHeadSha = await getRefSha(repo, repo.defaultBranch, options.fetcher);
	if (!currentHeadSha) {
		throw new ExtensionCodeConfigError(`Branche « ${repo.defaultBranch} » introuvable.`);
	}

	const targetCommit = await githubRequest<{ tree: { sha: string } }>(
		repo,
		`/repos/${repo.repoFullName}/git/commits/${input.targetSha}`,
		{ fetcher: options.fetcher }
	);

	const revertCommit = await githubRequest<{ sha: string }>(repo, `/repos/${repo.repoFullName}/git/commits`, {
		method: 'POST',
		body: {
			message: `revert: restore ${input.targetSha.slice(0, 7)} (${input.reason.slice(0, 80)})`,
			tree: targetCommit.tree.sha,
			parents: [currentHeadSha]
		},
		fetcher: options.fetcher
	});

	await githubRequest(repo, `/repos/${repo.repoFullName}/git/refs/heads/${encodeGitPath(repo.defaultBranch)}`, {
		method: 'PATCH',
		body: { sha: revertCommit.sha, force: false },
		fetcher: options.fetcher
	});

	return {
		commitSha: revertCommit.sha,
		restoredFromSha: input.targetSha
	};
}
