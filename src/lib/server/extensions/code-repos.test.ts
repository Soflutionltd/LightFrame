import { beforeEach, describe, expect, it } from 'vitest';
import { memoryD1 } from '../../../test/memory-d1';
import type { D1Like } from '#lib/db/d1-adapter.js';
import {
	ExtensionCodeConfigError,
	deleteExtensionCodeRepo,
	getExtensionCodeRepo,
	isAllowedExtensionCodePath,
	listExtensionCodeDrafts,
	normalizeDraftBranchName,
	renderPreviewUrl,
	resolveExtensionCodeRepo,
	saveExtensionCodeRepo,
	upsertExtensionCodeDraft,
	validateRepoFullName
} from './code-repos.js';

const INSTANCE_SECRET = 'instance-secret-at-least-32-chars-0123456789';

describe('extension code repos (Couche B1) — allowlist & SQLite persistence', () => {
	let db: D1Like;

	beforeEach(() => {
		db = memoryD1(['0068_extension_code_repos.sql']);
	});

	it('enforces strict path allowlist and blocks sensitive files and core LightFrame repos', () => {
		const allowed = ['apps/web/src/'];
		expect(isAllowedExtensionCodePath('apps/web/src/lib/components/gift-opening.svelte', allowed)).toBe(true);
		expect(isAllowedExtensionCodePath('apps/web/src/lib/questionnaire/flow.ts', allowed)).toBe(true);
		expect(isAllowedExtensionCodePath('apps/web/src/routes/layout.css', allowed)).toBe(true);

		// Outside allowlist
		expect(isAllowedExtensionCodePath('src/lib/server/index.ts', allowed)).toBe(false);
		// Traversal / config / secrets / lockfiles / CI
		expect(isAllowedExtensionCodePath('apps/web/src/../../wrangler.toml', allowed)).toBe(false);
		expect(isAllowedExtensionCodePath('apps/web/src/.env', allowed)).toBe(false);
		expect(isAllowedExtensionCodePath('apps/web/src/package.json', allowed)).toBe(false);
		expect(isAllowedExtensionCodePath('apps/web/src/wrangler.jsonc', allowed)).toBe(false);
		expect(isAllowedExtensionCodePath('apps/web/src/.github/workflows/ci.yml', allowed)).toBe(false);
		expect(isAllowedExtensionCodePath('apps/web/src/binary.wasm', allowed)).toBe(false);

		// Core LightFrame repos strictly forbidden
		expect(() => validateRepoFullName('Soflutionltd/lightframe-internal')).toThrow(ExtensionCodeConfigError);
		expect(() => validateRepoFullName('Soflutionltd/lightframe')).toThrow(ExtensionCodeConfigError);
		expect(validateRepoFullName('https://github.com/acme-studio/quiz-ext.git')).toBe('acme-studio/quiz-ext');
	});

	it('normalizes draft branch names and renders preview URL templates safely', () => {
		expect(normalizeDraftBranchName('Animation Chargement!')).toBe('ai-draft/animation-chargement');
		expect(normalizeDraftBranchName('ai-draft/fix-spin')).toBe('ai-draft/fix-spin');
		expect(renderPreviewUrl('https://{branch_slug}-quiz.workers.dev', 'ai-draft/fix-spin')).toBe(
			'https://ai-draft-fix-spin-quiz.workers.dev'
		);
	});

	it('encrypts GitHub token at rest, preserves it on metadata updates, and tracks drafts', async () => {
		const saved = await saveExtensionCodeRepo(
			db,
			{
				siteId: 'site-1',
				extensionKey: 'quiz-engine',
				repoFullName: 'acme-studio/quiz-ext',
				defaultBranch: 'main',
				allowedPaths: ['apps/web/src'],
				previewUrlTemplate: 'https://{branch_slug}-quiz.workers.dev',
				token: 'github_pat_11ABCDEFGH9999',
				updatedBy: 'user-1'
			},
			INSTANCE_SECRET
		);
		expect(saved.allowedPaths).toEqual(['apps/web/src/']);
		expect(saved.hasToken).toBe(true);
		expect(saved.tokenHint).toBe('gith…9999');

		const resolved = await resolveExtensionCodeRepo(db, 'site-1', 'quiz-engine', INSTANCE_SECRET);
		expect(resolved?.token).toBe('github_pat_11ABCDEFGH9999');

		// Updating without resending token keeps existing encrypted token
		await saveExtensionCodeRepo(
			db,
			{
				siteId: 'site-1',
				extensionKey: 'quiz-engine',
				repoFullName: 'acme-studio/quiz-ext',
				defaultBranch: 'main',
				allowedPaths: ['apps/web/src/', 'apps/web/static/'],
				updatedBy: 'user-1'
			},
			INSTANCE_SECRET
		);
		const resolvedAfter = await resolveExtensionCodeRepo(db, 'site-1', 'quiz-engine', INSTANCE_SECRET);
		expect(resolvedAfter?.token).toBe('github_pat_11ABCDEFGH9999');
		expect(resolvedAfter?.allowedPaths).toEqual(['apps/web/src/', 'apps/web/static/']);

		const draft = await upsertExtensionCodeDraft(db, {
			siteId: 'site-1',
			extensionKey: 'quiz-engine',
			branchName: 'ai-draft/spin-anim',
			prNumber: 12,
			prUrl: 'https://github.com/acme-studio/quiz-ext/pull/12',
			previewUrl: 'https://ai-draft-spin-anim-quiz.workers.dev',
			summary: 'Update loading animation',
			baseSha: 'aaaaaaa1111111',
			headSha: 'bbbbbbb2222222',
			createdBy: 'user-1'
		});
		expect(draft.status).toBe('draft');
		expect(await listExtensionCodeDrafts(db, 'site-1', 'quiz-engine')).toHaveLength(1);

		await deleteExtensionCodeRepo(db, 'site-1', 'quiz-engine');
		expect(await getExtensionCodeRepo(db, 'site-1', 'quiz-engine')).toBeNull();
	});
});
