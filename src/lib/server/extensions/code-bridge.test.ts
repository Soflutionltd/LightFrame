import { describe, expect, it, vi } from 'vitest';
import {
	getExtensionDraftStatus,
	listExtensionRepoFiles,
	proposeExtensionCodePatch,
	publishExtensionCodeDraft,
	readExtensionRepoFile,
	rollbackExtensionCodeToSha
} from './code-bridge.js';
import type { ResolvedExtensionCodeRepo } from './code-repos.js';

const mockRepo: ResolvedExtensionCodeRepo = {
	siteId: 'site-1',
	extensionKey: 'quiz-engine',
	provider: 'github',
	repoFullName: 'acme-studio/quiz-ext',
	defaultBranch: 'main',
	allowedPaths: ['apps/web/src/'],
	previewUrlTemplate: null,
	hasToken: true,
	tokenHint: 'gith…9999',
	updatedAt: '2026-12-10T18:00:00.000Z',
	updatedBy: 'user-1',
	token: 'ghp_test_token_123456'
};

describe('extension code bridge (GitHub API)', () => {
	it('filters listed files through the allowlist and reads UTF-8 file contents', async () => {
		const fetcher = vi.fn(async (input: RequestInfo | URL) => {
			const url = String(input);
			if (url.includes('/git/trees/')) {
				return Response.json({
					tree: [
						{ path: 'apps/web/src/lib/components/gift-opening.svelte', type: 'blob', size: 420, sha: 'sha1' },
						{ path: 'apps/web/wrangler.toml', type: 'blob', size: 120, sha: 'sha2' },
						{ path: '.github/workflows/deploy.yml', type: 'blob', size: 300, sha: 'sha3' },
						{ path: 'apps/web/src/lib/questionnaire/flow.ts', type: 'blob', size: 800, sha: 'sha4' }
					]
				});
			}
			if (url.includes('/contents/apps/web/src/lib/questionnaire/flow.ts')) {
				return Response.json({
					type: 'file',
					size: 24,
					sha: 'sha4',
					encoding: 'base64',
					content: btoa('export const ok = true;\n')
				});
			}
			return new Response('Not found', { status: 404 });
		}) as typeof fetch;

		const files = await listExtensionRepoFiles(mockRepo, { fetcher });
		expect(files.map((f) => f.path)).toEqual([
			'apps/web/src/lib/components/gift-opening.svelte',
			'apps/web/src/lib/questionnaire/flow.ts'
		]);

		const content = await readExtensionRepoFile(mockRepo, 'apps/web/src/lib/questionnaire/flow.ts', { fetcher });
		expect(content.content).toBe('export const ok = true;\n');

		await expect(readExtensionRepoFile(mockRepo, 'apps/web/wrangler.toml', { fetcher })).rejects.toThrow();
	});

	it('creates an atomic commit on ai-draft/* branch + opens a Pull Request', async () => {
		const calls: Array<{ method: string; url: string }> = [];
		const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = String(input);
			const method = init?.method ?? 'GET';
			calls.push({ method, url });

			if (url.endsWith('/git/ref/heads/main')) return Response.json({ object: { sha: 'base111' } });
			if (url.endsWith('/git/ref/heads/ai-draft/anim-spin')) return new Response('Not found', { status: 404 });
			if (url.endsWith('/git/commits/base111')) return Response.json({ tree: { sha: 'tree000' } });
			if (method === 'POST' && url.endsWith('/git/blobs')) return Response.json({ sha: 'blob123' });
			if (method === 'POST' && url.endsWith('/git/trees')) return Response.json({ sha: 'tree999' });
			if (method === 'POST' && url.endsWith('/git/commits')) return Response.json({ sha: 'commit777' });
			if (method === 'POST' && url.endsWith('/git/refs')) return Response.json({ ref: 'refs/heads/ai-draft/anim-spin' });
			if (method === 'GET' && url.includes('/pulls?state=open')) return Response.json([]);
			if (method === 'POST' && url.endsWith('/pulls')) {
				return Response.json({ number: 42, html_url: 'https://github.com/acme-studio/quiz-ext/pull/42' });
			}
			return new Response('Unhandled', { status: 500 });
		}) as typeof fetch;

		const res = await proposeExtensionCodePatch(
			mockRepo,
			{
				branchSlug: 'anim-spin',
				summary: 'Improve gift loading animation',
				files: [{ path: 'apps/web/src/lib/components/gift-opening.svelte', content: '<div class="gift-spin"></div>' }]
			},
			{ fetcher }
		);

		expect(res.branchName).toBe('ai-draft/anim-spin');
		expect(res.baseSha).toBe('base111');
		expect(res.headSha).toBe('commit777');
		expect(res.prNumber).toBe(42);
		expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/pulls'))).toBe(true);
	});

	it('extracts Preview URL and CI status, merges PR on publish, and restores tree on rollback', async () => {
		const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = String(input);
			const method = init?.method ?? 'GET';
			if (url.includes('/check-runs')) {
				return Response.json({
					check_runs: [
						{
							name: 'Cloudflare Workers Builds',
							status: 'completed',
							conclusion: 'success',
							details_url: 'https://ai-draft-anim-spin-quiz.acme.workers.dev',
							output: { title: 'Preview ready', summary: 'Deployed to https://ai-draft-anim-spin-quiz.acme.workers.dev' }
						}
					]
				});
			}
			if (method === 'PUT' && url.endsWith('/pulls/42/merge')) {
				return Response.json({ merged: true, sha: 'merged888', message: 'Merged' });
			}
			if (url.endsWith('/git/ref/heads/main')) return Response.json({ object: { sha: 'merged888' } });
			if (url.endsWith('/git/commits/bace111')) return Response.json({ tree: { sha: 'treebace111' } });
			if (method === 'POST' && url.endsWith('/git/commits')) return Response.json({ sha: 'revert999' });
			if (method === 'PATCH' && url.endsWith('/git/refs/heads/main')) return Response.json({ object: { sha: 'revert999' } });
			return new Response('Not found', { status: 404 });
		}) as typeof fetch;

		const status = await getExtensionDraftStatus(mockRepo, 'ai-draft/anim-spin', { prNumber: 42, fetcher });
		expect(status.overall).toBe('success');
		expect(status.previewUrl).toBe('https://ai-draft-anim-spin-quiz.acme.workers.dev');

		const merged = await publishExtensionCodeDraft(mockRepo, { prNumber: 42, commitTitle: 'Ship anim' }, { fetcher });
		expect(merged.mergeCommitSha).toBe('merged888');

		const rolledBack = await rollbackExtensionCodeToSha(
			mockRepo,
			{ targetSha: 'bace111', reason: 'regression' },
			{ fetcher }
		);
		expect(rolledBack.commitSha).toBe('revert999');
		expect(rolledBack.restoredFromSha).toBe('bace111');
	});
});
