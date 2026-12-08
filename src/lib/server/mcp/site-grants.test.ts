import { describe, expect, it } from 'vitest';
import { memoryD1 } from '../../../test/memory-d1';
import { grantSite, hasSiteGrant, listAssistantActivity, listGrantedSiteIds, listSiteGrants, noteAssistantActivity, revokeAllSites, revokeMemberSites, revokeSite, setGrantedSites } from './site-grants';

const CLAUDE = { userId: 'agence', clientId: 'https://claude.ai/oauth/mcp-oauth-client-metadata' };
const CURSOR = { userId: 'agence', clientId: 'cursor-client' };
const CLIENT = { userId: 'client', clientId: 'https://claude.ai/oauth/mcp-oauth-client-metadata' };

const fresh = () => memoryD1(['0036_assistant_site_grants.sql', '0050_site_presence.sql']);

describe('sites ouverts aux assistants', () => {
	it('un assistant connecté ne voit aucun site tant qu’on ne lui en ouvre pas', async () => {
		const db = fresh();
		expect(await hasSiteGrant(db, CLAUDE, 'villart')).toBe(false);
		expect(await listGrantedSiteIds(db, CLAUDE)).toEqual([]);
	});

	it('ouvre un site à un seul assistant, sans toucher aux autres', async () => {
		const db = fresh();
		await grantSite(db, CLAUDE, 'villart', 'agence');
		await grantSite(db, CLAUDE, 'villart', 'agence');
		expect(await hasSiteGrant(db, CLAUDE, 'villart')).toBe(true);
		expect(await hasSiteGrant(db, CURSOR, 'villart')).toBe(false);
		expect(await hasSiteGrant(db, CLIENT, 'villart')).toBe(false);
		expect(await listSiteGrants(db, 'villart')).toHaveLength(1);
	});

	it('retire un site sans fermer les autres', async () => {
		const db = fresh();
		await grantSite(db, CLAUDE, 'villart', 'agence');
		await grantSite(db, CLAUDE, 'atelier', 'agence');
		await revokeSite(db, CLAUDE, 'villart');
		expect(await listGrantedSiteIds(db, CLAUDE)).toEqual(['atelier']);
	});

	it('l’accord remplace les sites cochés, et ignore ceux où le compte n’a aucun rôle', async () => {
		const db = fresh();
		await grantSite(db, CLAUDE, 'villart', 'agence');
		await setGrantedSites(db, CLAUDE, ['atelier', 'atelier', 'site-d-un-autre'], ['villart', 'atelier']);
		expect(await listGrantedSiteIds(db, CLAUDE)).toEqual(['atelier']);
	});

	it('la déconnexion ferme tous les sites de cet assistant, et seulement de lui', async () => {
		const db = fresh();
		await grantSite(db, CLAUDE, 'villart', 'agence');
		await grantSite(db, CLAUDE, 'atelier', 'agence');
		await grantSite(db, CURSOR, 'villart', 'agence');
		expect((await revokeAllSites(db, CLAUDE)).sort()).toEqual(['atelier', 'villart']);
		expect(await revokeAllSites(db, CLAUDE)).toEqual([]);
		expect(await listGrantedSiteIds(db, CLAUDE)).toEqual([]);
		expect(await listGrantedSiteIds(db, CURSOR)).toEqual(['villart']);
	});

	it('un compte retiré du site perd aussi les accès de ses assistants à ce site', async () => {
		const db = fresh();
		await grantSite(db, CLAUDE, 'villart', 'agence');
		await grantSite(db, CLAUDE, 'atelier', 'agence');
		await grantSite(db, CLIENT, 'villart', 'client');
		await revokeMemberSites(db, 'villart', 'agence');
		expect(await listGrantedSiteIds(db, CLAUDE)).toEqual(['atelier']);
		expect(await hasSiteGrant(db, CLIENT, 'villart')).toBe(true);
	});
});

describe('activité des assistants', () => {
	const NOW = new Date('2026-12-04T10:00:00.000Z');
	const at = (ms: number) => new Date(NOW.getTime() + ms);

	it('note l’activité au plus une fois par minute, sauf si l’action ou la page change', async () => {
		const db = fresh();
		await grantSite(db, CLAUDE, 'villart', 'agence');
		expect(await noteAssistantActivity(db, CLAUDE, 'villart', { action: 'edit', pageId: 'accueil' }, NOW)).toBe(true);
		expect(await noteAssistantActivity(db, CLAUDE, 'villart', { action: 'edit', pageId: 'accueil' }, at(30_000))).toBe(false);
		expect(await noteAssistantActivity(db, CLAUDE, 'villart', { action: 'edit', pageId: 'contact' }, at(31_000))).toBe(true);
		expect(await noteAssistantActivity(db, CLAUDE, 'villart', { action: 'publish', pageId: 'contact' }, at(32_000))).toBe(true);
		expect(await noteAssistantActivity(db, CLAUDE, 'villart', { action: 'publish', pageId: 'contact' }, at(93_000))).toBe(true);
		expect(await listAssistantActivity(db, 'villart', NOW)).toEqual([{ ...CLAUDE, lastUsedAt: at(93_000).toISOString(), action: 'publish', pageId: 'contact' }]);
		expect((await listSiteGrants(db, 'villart'))[0].lastUsedAt).toBe(at(93_000).toISOString());
	});

	it('ne note rien pour un site qui n’est pas ouvert à l’assistant', async () => {
		const db = fresh();
		expect(await noteAssistantActivity(db, CLAUDE, 'villart', { action: 'read', pageId: null }, NOW)).toBe(false);
		expect(await listAssistantActivity(db, 'villart', at(-60_000))).toEqual([]);
	});
});
