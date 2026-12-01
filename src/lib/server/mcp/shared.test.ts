/**
 * Accord demandé par un outil : le choix « laisser faire mon assistant » ne vaut pas pour ce qui
 * ne se défait pas.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryD1 } from '../../../test/memory-d1';
import type { D1Like } from '#lib/db/d1-adapter.js';
import type { ApprovalDetails } from '#lib/utils/mcp-approval.js';
import { decideApproval, setAutonomy } from './approvals.js';
import { awaitingApproval, type McpCaller } from './shared.js';

let db: D1Like;
vi.mock('#lib/db/server.js', () => ({ getServerD1: vi.fn(() => db) }));
// Lu pour l'adresse de la page d'accord ; son module tire le client du navigateur.
vi.mock('#lib/server/site-loader.js', () => ({ isSiteInstance: () => false }));

const caller: McpCaller = {
	userId: 'ana',
	clientId: 'assistant-1',
	origin: 'https://site.example',
	email: null,
	context: { ip: null, userAgent: null, country: null, path: '/mcp' },
	toolNames: []
};
const details: ApprovalDetails = { kind: 'page_delete', title: 'Ancienne page', path: '/ancienne', online: false };
const ask = (over: { always?: boolean; approvalId?: string } = {}) =>
	awaitingApproval(caller, { tool: 'page_delete', siteId: 'site-1', request: { page_id: 'page-1' }, approvalId: over.approvalId, summary: 'Delete', details, always: over.always });
const payloadOf = (result: Awaited<ReturnType<typeof ask>>) => JSON.parse((result?.content[0] as { text: string }).text) as Record<string, unknown>;

describe('accord demandé par un outil', () => {
	beforeEach(() => {
		db = memoryD1(['0032_mcp_approvals.sql', '0033_mcp_autonomy.sql']);
	});

	it('laisse agir sans accord quand la personne laisse faire son assistant', async () => {
		await setAutonomy(db, 'ana', 'site-1', 'always');
		expect(await ask()).toBeNull();
	});

	it('demande quand même l’accord pour ce qui ne se défait pas', async () => {
		await setAutonomy(db, 'ana', 'site-1', 'always');
		const asked = payloadOf(await ask({ always: true }));
		expect(asked.approval_required).toBe(true);
		expect(typeof asked.approval_id).toBe('string');
	});

	it('n’agit qu’une fois la demande acceptée, et une seule fois', async () => {
		await setAutonomy(db, 'ana', 'site-1', 'always');
		const approvalId = payloadOf(await ask({ always: true })).approval_id as string;
		expect((await ask({ always: true, approvalId }))?.isError).toBe(true);
		expect(await decideApproval(db, approvalId, 'ana', true)).toBe(true);
		expect(await ask({ always: true, approvalId })).toBeNull();
		expect((await ask({ always: true, approvalId }))?.isError).toBe(true);
	});
});
