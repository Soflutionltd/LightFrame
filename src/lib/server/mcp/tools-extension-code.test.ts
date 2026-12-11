import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryD1 } from '../../../test/memory-d1';
import type { D1Like } from '#lib/db/d1-adapter.js';
import type { Site } from '#lib/types/index.js';
import type { McpCaller } from './shared.js';
import { saveExtensionCodeRepo, upsertExtensionCodeDraft } from '#lib/server/extensions/code-repos.js';

const INSTANCE_SECRET = 'instance-secret-at-least-32-chars-0123456789';

let db: D1Like;
let lastApprovalAlways: boolean | undefined;
let approvalResponse: { content: Array<{ type: 'text'; text: string }> } | null = null;

const mockSite: Site = {
	id: 'site-1',
	user_id: 'owner-1',
	name: 'Mon Site',
	slug: 'mon-site',
	favicon_url: undefined,
	global_styles: {},
	seo_defaults: {},
	settings: {},
	extensions: [],
	sidebar_hidden_extensions: [],
	linked_screens: [{ label: 'Questionnaire', path: '/admin/quiz', extensionId: 'quiz-engine' }],
	is_published: true,
	created_at: '2026-01-01T00:00:00.000Z',
	updated_at: '2026-01-01T00:00:00.000Z'
};

vi.mock('#lib/server/site-access.js', () => ({
	requireSiteAccess: async () => ({ site: mockSite, role: 'owner' })
}));

vi.mock('#lib/server/platform.js', () => ({
	getEnvString: (key: string) => (key === 'BETTER_AUTH_SECRET' ? INSTANCE_SECRET : '')
}));

vi.mock('#lib/db/server.js', () => ({
	getServerD1: () => db
}));

vi.mock('./shared.js', async (importOriginal) => {
	const actual = await importOriginal<typeof import('./shared.js')>();
	return {
		...actual,
		awaitingApproval: async (_caller: unknown, input: { always?: boolean }) => {
			lastApprovalAlways = input.always;
			return approvalResponse;
		},
		liveWriteDone: async (_caller: unknown, _info: unknown, payload: Record<string, unknown>) => actual.success(payload)
	};
});

const { extensionCodeTools } = await import('./tools-extension-code.js');

const caller: McpCaller = {
	userId: 'owner-1',
	clientId: 'claude-client',
	origin: 'https://demo.example',
	email: 'owner@example.com',
	context: { ip: null, country: null, userAgent: null, path: '/mcp' },
	toolNames: extensionCodeTools.map((t) => t.name)
};

const publishTool = extensionCodeTools.find((t) => t.name === 'extension_code_publish')!;
const rollbackTool = extensionCodeTools.find((t) => t.name === 'extension_code_rollback')!;

describe('MCP extension code tools (Couche B1 guards)', () => {
	const originalFetch = globalThis.fetch;

	beforeEach(async () => {
		db = memoryD1(['0068_extension_code_repos.sql']);
		lastApprovalAlways = undefined;
		approvalResponse = null;
		await saveExtensionCodeRepo(
			db,
			{
				siteId: 'site-1',
				extensionKey: 'quiz-engine',
				repoFullName: 'acme-studio/quiz-ext',
				defaultBranch: 'main',
				allowedPaths: ['apps/web/src/'],
				token: 'github_pat_11TEST1234',
				updatedBy: 'owner-1'
			},
			INSTANCE_SECRET
		);
	});

	afterEach(() => {
		globalThis.fetch = originalFetch;
	});

	it('blocks publishing when CI checks fail and enforces always:true approval when green', async () => {
		await upsertExtensionCodeDraft(db, {
			siteId: 'site-1',
			extensionKey: 'quiz-engine',
			branchName: 'ai-draft/anim',
			prNumber: 7,
			prUrl: 'https://github.com/acme-studio/quiz-ext/pull/7',
			previewUrl: 'https://ai-draft-anim-quiz.workers.dev',
			summary: 'Update animation',
			baseSha: '1111111aaaaaaa',
			headSha: '2222222bbbbbbb'
		});

		// Failing CI blocks publish
		globalThis.fetch = vi.fn(async () =>
			Response.json({
				check_runs: [{ name: 'svelte-check', status: 'completed', conclusion: 'failure', output: { summary: 'TS error' } }]
			})
		) as typeof fetch;

		const failedRes = await publishTool.run(caller, {
			site_id: 'site-1',
			extension_id: 'quiz-engine',
			branch_name: 'ai-draft/anim'
		});
		expect(failedRes.isError).toBe(true);

		// Passing CI requires explicit human approval (`always: true`)
		globalThis.fetch = vi.fn(async () =>
			Response.json({
				check_runs: [{ name: 'svelte-check', status: 'completed', conclusion: 'success' }]
			})
		) as typeof fetch;
		approvalResponse = { content: [{ type: 'text', text: JSON.stringify({ approval_required: true }) }] };

		const pendingRes = await publishTool.run(caller, {
			site_id: 'site-1',
			extension_id: 'quiz-engine',
			branch_name: 'ai-draft/anim'
		});
		expect(pendingRes.isError).not.toBe(true);
		expect(lastApprovalAlways).toBe(true);
	});

	it('enforces always:true approval on extension_code_rollback', async () => {
		const draft = await upsertExtensionCodeDraft(db, {
			siteId: 'site-1',
			extensionKey: 'quiz-engine',
			branchName: 'ai-draft/anim',
			prNumber: 7,
			summary: 'Update animation',
			status: 'published',
			baseSha: '1111111aaaaaaa',
			mergeCommitSha: '3333333ccccccc'
		});

		approvalResponse = { content: [{ type: 'text', text: JSON.stringify({ approval_required: true }) }] };
		const pendingRes = await rollbackTool.run(caller, {
			site_id: 'site-1',
			extension_id: 'quiz-engine',
			draft_id: draft.id
		});
		expect(pendingRes.isError).not.toBe(true);
		expect(lastApprovalAlways).toBe(true);
	});
});
