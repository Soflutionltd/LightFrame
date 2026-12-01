/**
 * Accord donné dans l'administration aux mises en ligne d'un assistant, sur un vrai SQLite
 * portant la migration.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { memoryD1 } from '../../../test/memory-d1';
import type { D1Like } from '#lib/db/d1-adapter.js';
import type { ApprovalDetails } from '#lib/utils/mcp-approval.js';
import {
	MAX_PENDING_APPROVALS,
	consumeApproval,
	createApproval,
	decideApproval,
	findApproval,
	getAutonomy,
	isAutonomyChoice,
	listPendingApprovals,
	setAutonomy
} from './approvals.js';

const details: ApprovalDetails = { kind: 'page_publish', pageId: 'page-1', title: 'Accueil', path: '/accueil', hosts: [] };
const request = { page_id: 'page-1', revision: 'r1' };
const ask = (db: D1Like, userId = 'ana') => createApproval(db, { userId, siteId: 'site-1', tool: 'page_publish', request, summary: 'Publish', details });
const use = (db: D1Like, id: string, over: Partial<{ userId: string; tool: string; request: unknown }> = {}) =>
	consumeApproval(db, { id, userId: 'ana', tool: 'page_publish', request, ...over });

describe('accord d’une mise en ligne', () => {
	let db: D1Like;

	beforeEach(() => {
		db = memoryD1(['0032_mcp_approvals.sql']);
	});

	it('ne laisse rien passer tant que la personne n’a pas accepté', async () => {
		const approval = await ask(db);
		expect(approval?.status).toBe('pending');
		expect(await use(db, approval!.id)).toBe('pending');
		expect((await listPendingApprovals(db, 'ana', 'site-1')).map((row) => row.id)).toEqual([approval!.id]);
	});

	it('sert une seule fois après l’accord', async () => {
		const approval = await ask(db);
		expect(await decideApproval(db, approval!.id, 'ana', true)).toBe(true);
		expect(await use(db, approval!.id)).toBe('granted');
		expect(await use(db, approval!.id)).toBe('unknown');
		expect(await listPendingApprovals(db, 'ana', 'site-1')).toEqual([]);
	});

	it('ne vaut que pour le même compte, le même outil et la même demande', async () => {
		const approval = await ask(db);
		await decideApproval(db, approval!.id, 'ana', true);
		expect(await use(db, approval!.id, { userId: 'noah' })).toBe('unknown');
		expect(await use(db, approval!.id, { tool: 'post_publish' })).toBe('unknown');
		expect(await use(db, approval!.id, { request: { page_id: 'page-1', revision: 'r2' } })).toBe('unknown');
		expect(await use(db, approval!.id)).toBe('granted');
	});

	it('n’est acceptée que par le compte à qui elle est adressée', async () => {
		const approval = await ask(db);
		expect(await findApproval(db, approval!.id, 'noah')).toBeNull();
		expect(await decideApproval(db, approval!.id, 'noah', true)).toBe(false);
		expect(await use(db, approval!.id)).toBe('pending');
	});

	it('garde un refus, et ne se décide qu’une fois', async () => {
		const approval = await ask(db);
		expect(await decideApproval(db, approval!.id, 'ana', false)).toBe(true);
		expect(await decideApproval(db, approval!.id, 'ana', true)).toBe(false);
		expect(await use(db, approval!.id)).toBe('denied');
	});

	it('expire : ni acceptée ni utilisable après le délai', async () => {
		const approval = await ask(db);
		await db.prepare('UPDATE mcp_approvals SET expires_at = ?1 WHERE id = ?2').bind(new Date(Date.now() - 1000).toISOString(), approval!.id).run();
		expect(await decideApproval(db, approval!.id, 'ana', true)).toBe(false);
		expect(await use(db, approval!.id)).toBe('unknown');
		await db.prepare("UPDATE mcp_approvals SET status = 'approved' WHERE id = ?1").bind(approval!.id).run();
		expect(await use(db, approval!.id)).toBe('unknown');
	});

	it('refuse d’empiler les demandes en attente', async () => {
		for (let index = 0; index < MAX_PENDING_APPROVALS; index += 1) expect(await ask(db)).not.toBeNull();
		expect(await ask(db)).toBeNull();
		expect(await ask(db, 'noah')).not.toBeNull();
	});
});

describe('assistant laissé libre de mettre en ligne', () => {
	let db: D1Like;

	beforeEach(() => {
		db = memoryD1(['0033_mcp_autonomy.sql']);
	});

	it('demande l’accord tant que la personne n’a rien choisi', async () => {
		expect(await getAutonomy(db, 'ana', 'site-1')).toEqual({ mode: 'ask' });
	});

	it('vaut pour ce compte et ce site seulement', async () => {
		await setAutonomy(db, 'ana', 'site-1', 'always');
		expect(await getAutonomy(db, 'ana', 'site-1')).toEqual({ mode: 'free', until: null });
		expect(await getAutonomy(db, 'ana', 'site-2')).toEqual({ mode: 'ask' });
		expect(await getAutonomy(db, 'noah', 'site-1')).toEqual({ mode: 'ask' });
	});

	it('revient toute seule à l’accord à la fin de la période', async () => {
		await setAutonomy(db, 'ana', 'site-1', 'hour');
		const autonomy = await getAutonomy(db, 'ana', 'site-1');
		expect(autonomy.mode).toBe('free');
		const until = autonomy.mode === 'free' && autonomy.until ? Date.parse(autonomy.until) : 0;
		expect(until - Date.now()).toBeGreaterThan(59 * 60 * 1000);
		expect(until - Date.now()).toBeLessThanOrEqual(60 * 60 * 1000);
		expect(await getAutonomy(db, 'ana', 'site-1', until + 1)).toEqual({ mode: 'ask' });
	});

	it('demande l’accord si la date de fin est illisible', async () => {
		await setAutonomy(db, 'ana', 'site-1', 'hour');
		await db.prepare("UPDATE mcp_autonomy SET until = 'pas-une-date'").run();
		expect(await getAutonomy(db, 'ana', 'site-1')).toEqual({ mode: 'ask' });
	});

	it('se remplace et se désactive', async () => {
		await setAutonomy(db, 'ana', 'site-1', 'day');
		await setAutonomy(db, 'ana', 'site-1', 'always');
		expect(await getAutonomy(db, 'ana', 'site-1')).toEqual({ mode: 'free', until: null });
		await setAutonomy(db, 'ana', 'site-1', 'ask');
		expect(await getAutonomy(db, 'ana', 'site-1')).toEqual({ mode: 'ask' });
	});

	it('ne reconnaît que les quatre choix prévus', () => {
		expect(['ask', 'hour', 'day', 'always'].every(isAutonomyChoice)).toBe(true);
		expect([null, '', 'forever', 1].some(isAutonomyChoice)).toBe(false);
	});
});
