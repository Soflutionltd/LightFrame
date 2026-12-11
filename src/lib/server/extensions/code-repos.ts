/**
 * LIGHTFRAME — Configuration et sécurité des dépôts de code d'extensions (Couche B1).
 *
 * Stocke le lien `(site_id, extension_key) -> dépôt Git` avec jeton chiffré AES-GCM
 * (`#lib/server/backup/secret.js`) et applique une liste blanche stricte sur les chemins de fichiers
 * que l'IA est autorisée à lire ou proposer en brouillon.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import { decryptSecret, encryptSecret } from '#lib/server/backup/secret.js';

const SECRET_PURPOSE = 'extension-code-github-token';
const REPO_NAME_RE = /^[A-Za-z0-9_.-]{1,64}\/[A-Za-z0-9_.-]{1,100}$/;
const BRANCH_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,119}$/;
const EXTENSION_KEY_RE = /^[a-z0-9][a-z0-9_-]{0,79}$/i;

/** Dépôts cœur LightFrame strictement interdits en écriture par l'IA d'un site client. */
const FORBIDDEN_REPO_PATTERNS: ReadonlyArray<RegExp> = [
	/^soflutionltd\/lightframe(?:-internal|-core)?$/i
];

/** Extensions de fichiers éditables dans un projet d'extension (code, composants, styles, contenus). */
const ALLOWED_FILE_EXTENSIONS = new Set([
	'.ts',
	'.tsx',
	'.js',
	'.jsx',
	'.mjs',
	'.cjs',
	'.svelte',
	'.css',
	'.scss',
	'.html',
	'.json',
	'.svg',
	'.md',
	'.txt'
]);

/** Segments ou fichiers sensibles toujours bloqués, même si un préfixe plus large était configuré. */
const BLOCKED_PATH_PATTERNS: ReadonlyArray<RegExp> = [
	/(^|\/)\.\.?(\/|$)/,
	/(^|\/)\.git(\/|$)/i,
	/(^|\/)\.github(\/|$)/i,
	/(^|\/)\.env(\.|$)/i,
	/(^|\/)node_modules(\/|$)/i,
	/(^|\/)wrangler\.(toml|json|jsonc)$/i,
	/(^|\/)package(-lock)?\.json$/i,
	/(^|\/)(pnpm-lock\.yaml|yarn\.lock|bun\.lockb?)$/i,
	/(^|\/)(dockerfile|docker-compose\.ya?ml)$/i,
	/(^|\/)(dev\.vars|\.dev\.vars)$/i
];

export type ExtensionCodeProvider = 'github';

export interface ExtensionCodeRepoConfig {
	siteId: string;
	extensionKey: string;
	provider: ExtensionCodeProvider;
	repoFullName: string;
	defaultBranch: string;
	allowedPaths: string[];
	previewUrlTemplate: string | null;
	hasToken: boolean;
	tokenHint: string;
	updatedAt: string;
	updatedBy: string | null;
}

export interface ResolvedExtensionCodeRepo extends ExtensionCodeRepoConfig {
	token: string;
}

export interface ExtensionCodeDraft {
	id: string;
	siteId: string;
	extensionKey: string;
	branchName: string;
	prNumber: number | null;
	prUrl: string | null;
	previewUrl: string | null;
	summary: string;
	status: 'draft' | 'published' | 'reverted';
	baseSha: string | null;
	headSha: string | null;
	mergeCommitSha: string | null;
	createdBy: string | null;
	createdAt: string;
	updatedAt: string;
}

export class ExtensionCodeConfigError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ExtensionCodeConfigError';
	}
}

export function normalizeExtensionKey(raw: string): string {
	const cleaned = raw.trim().toLowerCase();
	if (!EXTENSION_KEY_RE.test(cleaned)) {
		throw new ExtensionCodeConfigError('Identifiant d’extension invalide.');
	}
	return cleaned;
}

export function validateRepoFullName(raw: string): string {
	const trimmed = raw.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/^\/+|\/+$/g, '');
	if (!REPO_NAME_RE.test(trimmed)) {
		throw new ExtensionCodeConfigError('Nom de dépôt GitHub invalide (format attendu : proprietaire/depot).');
	}
	for (const forbidden of FORBIDDEN_REPO_PATTERNS) {
		if (forbidden.test(trimmed)) {
			throw new ExtensionCodeConfigError('Le dépôt cœur de LightFrame ne peut jamais être modifié par l’IA d’un site.');
		}
	}
	return trimmed;
}

export function validateBranchName(raw: string): string {
	const trimmed = raw.trim();
	if (!BRANCH_NAME_RE.test(trimmed) || trimmed.includes('..') || trimmed.endsWith('/') || trimmed.endsWith('.lock')) {
		throw new ExtensionCodeConfigError('Nom de branche Git invalide.');
	}
	return trimmed;
}

export function normalizeAllowedPaths(raw: readonly string[]): string[] {
	const out: string[] = [];
	for (const entry of raw.slice(0, 12)) {
		const normalized = entry.trim().replace(/^\/+/, '').replace(/\\/g, '/');
		if (!normalized) continue;
		if (normalized.includes('..') || normalized.startsWith('.git') || normalized.startsWith('.github')) {
			throw new ExtensionCodeConfigError(`Chemin autorisé interdit : ${normalized}`);
		}
		const prefix = normalized.endsWith('/') ? normalized : `${normalized}/`;
		if (!out.includes(prefix)) out.push(prefix);
	}
	if (out.length === 0) {
		throw new ExtensionCodeConfigError('Au moins un dossier autorisé est requis (ex. src/ ou apps/web/src/).');
	}
	return out;
}

export function validatePreviewUrlTemplate(raw: string | null | undefined): string | null {
	if (!raw || !raw.trim()) return null;
	const trimmed = raw.trim();
	if (trimmed.length > 300) {
		throw new ExtensionCodeConfigError('Modèle d’URL de prévisualisation trop long.');
	}
	const probe = trimmed.replace(/\{branch_slug\}/g, 'preview-branch');
	let parsed: URL;
	try {
		parsed = new URL(probe);
	} catch {
		throw new ExtensionCodeConfigError('Modèle d’URL de prévisualisation invalide (https:// attendu).');
	}
	if (parsed.protocol !== 'https:') {
		throw new ExtensionCodeConfigError('Le modèle d’URL de prévisualisation doit utiliser HTTPS.');
	}
	return trimmed;
}

/** Vérifie strictement qu'un chemin de fichier dans le dépôt peut être lu ou édité par l'IA. */
export function isAllowedExtensionCodePath(rawPath: string, allowedPaths: readonly string[]): boolean {
	if (!rawPath || rawPath.length > 300 || rawPath.includes('\\') || rawPath.startsWith('/')) return false;
	const normalized = rawPath.trim();
	if (!normalized || normalized.endsWith('/')) return false;
	for (const blocked of BLOCKED_PATH_PATTERNS) {
		if (blocked.test(normalized)) return false;
	}
	const dotIdx = normalized.lastIndexOf('.');
	if (dotIdx <= normalized.lastIndexOf('/')) return false;
	const ext = normalized.slice(dotIdx).toLowerCase();
	if (!ALLOWED_FILE_EXTENSIONS.has(ext)) return false;

	return allowedPaths.some((prefix) => {
		const cleanPrefix = prefix.endsWith('/') ? prefix : `${prefix}/`;
		return normalized.startsWith(cleanPrefix);
	});
}

export function maskTokenHint(token: string): string {
	const trimmed = token.trim();
	if (trimmed.length <= 8) return '••••';
	return `${trimmed.slice(0, 4)}…${trimmed.slice(-4)}`;
}

/** Construit un nom de branche brouillon sûr et déterministe (`ai-draft/<slug>`). */
export function normalizeDraftBranchName(rawSlug: string): string {
	const clean = rawSlug
		.trim()
		.replace(/^ai-draft\//i, '')
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9-]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 60);
	if (!clean) {
		throw new ExtensionCodeConfigError('Nom de branche brouillon invalide.');
	}
	return `ai-draft/${clean}`;
}

export function renderPreviewUrl(template: string | null, branchName: string): string | null {
	if (!template) return null;
	const slug = branchName
		.toLowerCase()
		.replace(/[^a-z0-9-]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 45);
	return template.replace(/\{branch_slug\}/g, slug);
}

interface RepoRow {
	site_id: string;
	extension_key: string;
	provider: string;
	repo_full_name: string;
	default_branch: string;
	allowed_paths: string;
	preview_url_template: string | null;
	token_enc: string;
	token_hint: string;
	updated_at: string;
	updated_by: string | null;
}

interface DraftRow {
	id: string;
	site_id: string;
	extension_key: string;
	branch_name: string;
	pr_number: number | null;
	pr_url: string | null;
	preview_url: string | null;
	summary: string;
	status: string;
	base_sha: string | null;
	head_sha: string | null;
	merge_commit_sha: string | null;
	created_by: string | null;
	created_at: string;
	updated_at: string;
}

function parseAllowedPathsJson(raw: string): string[] {
	try {
		const parsed = JSON.parse(raw) as unknown;
		if (Array.isArray(parsed)) {
			const list = parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
			if (list.length > 0) return list;
		}
	} catch {
		// Fall back to default
	}
	return ['src/'];
}

function mapRepoRow(row: RepoRow): ExtensionCodeRepoConfig {
	return {
		siteId: row.site_id,
		extensionKey: row.extension_key,
		provider: 'github',
		repoFullName: row.repo_full_name,
		defaultBranch: row.default_branch,
		allowedPaths: parseAllowedPathsJson(row.allowed_paths),
		previewUrlTemplate: row.preview_url_template || null,
		hasToken: Boolean(row.token_enc),
		tokenHint: row.token_hint || '',
		updatedAt: row.updated_at,
		updatedBy: row.updated_by
	};
}

function mapDraftRow(row: DraftRow): ExtensionCodeDraft {
	const status = row.status === 'published' || row.status === 'reverted' ? row.status : 'draft';
	return {
		id: row.id,
		siteId: row.site_id,
		extensionKey: row.extension_key,
		branchName: row.branch_name,
		prNumber: row.pr_number,
		prUrl: row.pr_url,
		previewUrl: row.preview_url,
		summary: row.summary,
		status,
		baseSha: row.base_sha,
		headSha: row.head_sha,
		mergeCommitSha: row.merge_commit_sha,
		createdBy: row.created_by,
		createdAt: row.created_at,
		updatedAt: row.updated_at
	};
}

function isMissingTableError(error: unknown): boolean {
	const msg = error instanceof Error ? error.message : String(error);
	return /no such table/i.test(msg);
}

export async function getExtensionCodeRepo(
	db: D1Like,
	siteId: string,
	extensionKey: string
): Promise<ExtensionCodeRepoConfig | null> {
	try {
		const key = normalizeExtensionKey(extensionKey);
		const row = await db
			.prepare('SELECT * FROM extension_code_repos WHERE site_id = ?1 AND extension_key = ?2')
			.bind(siteId, key)
			.first<RepoRow>();
		return row ? mapRepoRow(row) : null;
	} catch (err) {
		if (isMissingTableError(err)) return null;
		throw err;
	}
}

export async function resolveExtensionCodeRepo(
	db: D1Like,
	siteId: string,
	extensionKey: string,
	instanceSecret: string
): Promise<ResolvedExtensionCodeRepo | null> {
	try {
		const key = normalizeExtensionKey(extensionKey);
		const row = await db
			.prepare('SELECT * FROM extension_code_repos WHERE site_id = ?1 AND extension_key = ?2')
			.bind(siteId, key)
			.first<RepoRow>();
		if (!row || !row.token_enc) return null;
		const token = await decryptSecret(row.token_enc, instanceSecret, SECRET_PURPOSE);
		return { ...mapRepoRow(row), token };
	} catch (err) {
		if (isMissingTableError(err)) return null;
		throw err;
	}
}

export async function listExtensionCodeRepos(db: D1Like, siteId: string): Promise<ExtensionCodeRepoConfig[]> {
	try {
		const res = await db
			.prepare('SELECT * FROM extension_code_repos WHERE site_id = ?1 ORDER BY extension_key ASC')
			.bind(siteId)
			.all<RepoRow>();
		return (res.results ?? []).map(mapRepoRow);
	} catch (err) {
		if (isMissingTableError(err)) return [];
		throw err;
	}
}

export async function saveExtensionCodeRepo(
	db: D1Like,
	input: {
		siteId: string;
		extensionKey: string;
		repoFullName: string;
		defaultBranch?: string;
		allowedPaths: readonly string[];
		previewUrlTemplate?: string | null;
		token?: string;
		updatedBy: string;
	},
	instanceSecret: string
): Promise<ExtensionCodeRepoConfig> {
	const extensionKey = normalizeExtensionKey(input.extensionKey);
	const repoFullName = validateRepoFullName(input.repoFullName);
	const defaultBranch = validateBranchName(input.defaultBranch || 'main');
	const allowedPaths = normalizeAllowedPaths(input.allowedPaths);
	const previewUrlTemplate = validatePreviewUrlTemplate(input.previewUrlTemplate);

	const existing = await db
		.prepare('SELECT token_enc, token_hint FROM extension_code_repos WHERE site_id = ?1 AND extension_key = ?2')
		.bind(input.siteId, extensionKey)
		.first<{ token_enc: string; token_hint: string }>();

	let tokenEnc = existing?.token_enc ?? '';
	let tokenHint = existing?.token_hint ?? '';
	const plainToken = input.token?.trim() ?? '';
	if (plainToken) {
		tokenEnc = await encryptSecret(plainToken, instanceSecret, SECRET_PURPOSE);
		tokenHint = maskTokenHint(plainToken);
	}
	if (!tokenEnc) {
		throw new ExtensionCodeConfigError('Un jeton GitHub scopé au dépôt de l’extension est requis.');
	}

	const now = new Date().toISOString();
	await db
		.prepare(
			`INSERT INTO extension_code_repos
				(site_id, extension_key, provider, repo_full_name, default_branch, allowed_paths, preview_url_template, token_enc, token_hint, updated_at, updated_by)
			 VALUES (?1, ?2, 'github', ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
			 ON CONFLICT (site_id, extension_key) DO UPDATE SET
				repo_full_name = excluded.repo_full_name,
				default_branch = excluded.default_branch,
				allowed_paths = excluded.allowed_paths,
				preview_url_template = excluded.preview_url_template,
				token_enc = excluded.token_enc,
				token_hint = excluded.token_hint,
				updated_at = excluded.updated_at,
				updated_by = excluded.updated_by`
		)
		.bind(
			input.siteId,
			extensionKey,
			repoFullName,
			defaultBranch,
			JSON.stringify(allowedPaths),
			previewUrlTemplate,
			tokenEnc,
			tokenHint,
			now,
			input.updatedBy
		)
		.run();

	return {
		siteId: input.siteId,
		extensionKey,
		provider: 'github',
		repoFullName,
		defaultBranch,
		allowedPaths,
		previewUrlTemplate,
		hasToken: true,
		tokenHint,
		updatedAt: now,
		updatedBy: input.updatedBy
	};
}

export async function deleteExtensionCodeRepo(db: D1Like, siteId: string, extensionKey: string): Promise<void> {
	const key = normalizeExtensionKey(extensionKey);
	await db.prepare('DELETE FROM extension_code_repos WHERE site_id = ?1 AND extension_key = ?2').bind(siteId, key).run();
}

export async function upsertExtensionCodeDraft(
	db: D1Like,
	input: {
		id?: string;
		siteId: string;
		extensionKey: string;
		branchName: string;
		prNumber?: number | null;
		prUrl?: string | null;
		previewUrl?: string | null;
		summary: string;
		status?: 'draft' | 'published' | 'reverted';
		baseSha?: string | null;
		headSha?: string | null;
		mergeCommitSha?: string | null;
		createdBy?: string | null;
	}
): Promise<ExtensionCodeDraft> {
	const key = normalizeExtensionKey(input.extensionKey);
	const now = new Date().toISOString();

	const existing = await db
		.prepare('SELECT * FROM extension_code_drafts WHERE site_id = ?1 AND extension_key = ?2 AND branch_name = ?3 ORDER BY created_at DESC LIMIT 1')
		.bind(input.siteId, key, input.branchName)
		.first<DraftRow>();

	if (existing && (!input.id || existing.id === input.id)) {
		await db
			.prepare(
				`UPDATE extension_code_drafts SET
					pr_number = COALESCE(?2, pr_number),
					pr_url = COALESCE(?3, pr_url),
					preview_url = COALESCE(?4, preview_url),
					summary = ?5,
					status = COALESCE(?6, status),
					base_sha = COALESCE(?7, base_sha),
					head_sha = COALESCE(?8, head_sha),
					merge_commit_sha = COALESCE(?9, merge_commit_sha),
					updated_at = ?10
				 WHERE id = ?1`
			)
			.bind(
				existing.id,
				input.prNumber ?? null,
				input.prUrl ?? null,
				input.previewUrl ?? null,
				input.summary.slice(0, 500),
				input.status ?? null,
				input.baseSha ?? null,
				input.headSha ?? null,
				input.mergeCommitSha ?? null,
				now
			)
			.run();
		const updated = await db.prepare('SELECT * FROM extension_code_drafts WHERE id = ?1').bind(existing.id).first<DraftRow>();
		return mapDraftRow(updated!);
	}

	const id = input.id || crypto.randomUUID();
	await db
		.prepare(
			`INSERT INTO extension_code_drafts
				(id, site_id, extension_key, branch_name, pr_number, pr_url, preview_url, summary, status, base_sha, head_sha, merge_commit_sha, created_by, created_at, updated_at)
			 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?14)`
		)
		.bind(
			id,
			input.siteId,
			key,
			input.branchName,
			input.prNumber ?? null,
			input.prUrl ?? null,
			input.previewUrl ?? null,
			input.summary.slice(0, 500),
			input.status ?? 'draft',
			input.baseSha ?? null,
			input.headSha ?? null,
			input.mergeCommitSha ?? null,
			input.createdBy ?? null,
			now
		)
		.run();
	const inserted = await db.prepare('SELECT * FROM extension_code_drafts WHERE id = ?1').bind(id).first<DraftRow>();
	return mapDraftRow(inserted!);
}

export async function listExtensionCodeDrafts(
	db: D1Like,
	siteId: string,
	extensionKey: string,
	limit = 20
): Promise<ExtensionCodeDraft[]> {
	try {
		const key = normalizeExtensionKey(extensionKey);
		const res = await db
			.prepare('SELECT * FROM extension_code_drafts WHERE site_id = ?1 AND extension_key = ?2 ORDER BY updated_at DESC LIMIT ?3')
			.bind(siteId, key, Math.max(1, Math.min(50, limit)))
			.all<DraftRow>();
		return (res.results ?? []).map(mapDraftRow);
	} catch (err) {
		if (isMissingTableError(err)) return [];
		throw err;
	}
}

export async function getExtensionCodeDraftById(
	db: D1Like,
	siteId: string,
	extensionKey: string,
	draftId: string
): Promise<ExtensionCodeDraft | null> {
	try {
		const key = normalizeExtensionKey(extensionKey);
		const row = await db
			.prepare('SELECT * FROM extension_code_drafts WHERE id = ?1 AND site_id = ?2 AND extension_key = ?3')
			.bind(draftId, siteId, key)
			.first<DraftRow>();
		return row ? mapDraftRow(row) : null;
	} catch (err) {
		if (isMissingTableError(err)) return null;
		throw err;
	}
}

export async function getExtensionCodeDraftByBranch(
	db: D1Like,
	siteId: string,
	extensionKey: string,
	branchName: string
): Promise<ExtensionCodeDraft | null> {
	try {
		const key = normalizeExtensionKey(extensionKey);
		const row = await db
			.prepare('SELECT * FROM extension_code_drafts WHERE site_id = ?1 AND extension_key = ?2 AND branch_name = ?3 ORDER BY updated_at DESC LIMIT 1')
			.bind(siteId, key, branchName)
			.first<DraftRow>();
		return row ? mapDraftRow(row) : null;
	} catch (err) {
		if (isMissingTableError(err)) return null;
		throw err;
	}
}
