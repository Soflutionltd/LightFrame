import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryD1 } from '../../test/memory-d1';
import {
	accessToken,
	canSend,
	clientDocument,
	disconnect,
	finishConnect,
	keepAlive,
	mailRecords,
	pendingReturnTo,
	readConnection,
	sendViaResendConnect,
	setupDomain,
	startConnect
} from './resend-connect';

const SECRET = 'x'.repeat(40);
const ORIGIN = 'https://galerie-exemple.fr';
const DKIM = `p=${'A'.repeat(200)}`;

/** API Resend simulée : jetons tournants, domaines, envois. */
function fakeResend() {
	let generation = 0;
	let currentRefresh = 'refresh-0';
	const calls: string[] = [];
	const domains: Array<{ id: string; name: string; status: string }> = [];
	const sent: Array<Record<string, unknown>> = [];
	let revoked = false;

	const handler = async (input: RequestInfo | URL, init: RequestInit = {}) => {
		const url = new URL(String(input));
		const method = init.method ?? 'GET';
		calls.push(`${method} ${url.pathname}`);
		if (url.pathname === '/oauth/token') {
			const form = new URLSearchParams(String(init.body));
			const grant = form.get('grant_type');
			if (revoked || (grant === 'refresh_token' && form.get('refresh_token') !== currentRefresh)) {
				return Response.json({ error: 'invalid_grant' }, { status: 400 });
			}
			if (grant === 'authorization_code' && (form.get('code') !== 'code-ok' || !form.get('code_verifier'))) {
				return Response.json({ error: 'invalid_grant' }, { status: 400 });
			}
			generation += 1;
			currentRefresh = `refresh-${generation}`;
			return Response.json({ access_token: `access-${generation}`, refresh_token: currentRefresh, expires_in: 900, token_type: 'Bearer' });
		}
		if (url.pathname === '/oauth/revoke') {
			revoked = true;
			return new Response(null, { status: 200 });
		}
		const auth = new Headers(init.headers).get('authorization');
		if (auth !== `Bearer access-${generation}`) return Response.json({ message: 'jeton invalide' }, { status: 401 });
		if (url.pathname === '/domains' && method === 'GET') return Response.json({ data: domains });
		if (url.pathname === '/domains' && method === 'POST') {
			const body = JSON.parse(String(init.body)) as { name: string };
			const domain = { id: `dom-${domains.length + 1}`, name: body.name, status: 'not_started' };
			domains.push(domain);
			return Response.json(domain);
		}
		const domainMatch = /^\/domains\/([^/]+)(\/verify)?$/.exec(url.pathname);
		if (domainMatch) {
			const domain = domains.find((item) => item.id === domainMatch[1]);
			if (!domain) return Response.json({ message: 'introuvable' }, { status: 404 });
			if (domainMatch[2]) return Response.json({ object: 'domain', id: domain.id });
			return Response.json({
				...domain,
				records: [
					{ record: 'SPF', name: 'send', type: 'MX', value: 'feedback-smtp.eu-west-1.amazonses.com', priority: 10, status: domain.status },
					{ record: 'SPF', name: 'send', type: 'TXT', value: '"v=spf1 include:amazonses.com ~all"', status: domain.status },
					{ record: 'DKIM', name: 'resend._domainkey', type: 'TXT', value: DKIM, status: domain.status },
					{ record: 'Tracking', name: 'links.galerie-exemple.fr', type: 'CNAME', value: 'links1.resend-dns.com', status: domain.status }
				]
			});
		}
		if (url.pathname === '/emails' && method === 'POST') {
			sent.push(JSON.parse(String(init.body)) as Record<string, unknown>);
			return Response.json({ id: 'mail-1' });
		}
		return Response.json({ message: `route non simulée ${method} ${url.pathname}` }, { status: 404 });
	};
	return { handler, calls, domains, sent, revoke: () => (revoked = true) };
}

let api: ReturnType<typeof fakeResend>;
beforeEach(() => {
	api = fakeResend();
	vi.stubGlobal('fetch', vi.fn(api.handler));
});
afterEach(() => vi.unstubAllGlobals());

function seed() {
	const db = memoryD1(['0006_instance_settings.sql']);
	db.raw.exec('CREATE TABLE sites (id TEXT PRIMARY KEY, name TEXT, created_at TEXT)');
	db.raw.exec("INSERT INTO sites VALUES ('s1', 'La Galerie', '2026-12-01')");
	return db;
}

/** Autorisation complète : départ vers Resend puis retour avec le code. */
async function connect(db: ReturnType<typeof seed>, now = Date.now()) {
	const authorize = new URL(await startConnect(db, { origin: ORIGIN, siteId: 's1', userId: 'u-owner' }, now));
	const callback = new URL(`${ORIGIN}/oauth/resend/callback?code=code-ok&state=${authorize.searchParams.get('state')}&iss=${encodeURIComponent('https://api.resend.com')}`);
	return { authorize, siteId: await finishConnect(db, SECRET, callback, 'u-owner', now) };
}

describe('connexion du compte Resend', () => {
	it('présente le site par son propre document, sur son propre nom', () => {
		expect(clientDocument(ORIGIN, 'La Galerie')).toMatchObject({
			client_id: `${ORIGIN}/oauth/resend/client.json`,
			redirect_uris: [`${ORIGIN}/oauth/resend/callback`],
			token_endpoint_auth_method: 'none',
			scope: 'full_access'
		});
	});

	it('envoie chez Resend avec PKCE, puis garde les jetons chiffrés', async () => {
		const db = seed();
		const { authorize, siteId } = await connect(db);
		expect(siteId).toBe('s1');
		expect(authorize.origin).toBe('https://api.resend.com');
		expect(authorize.searchParams.get('code_challenge_method')).toBe('S256');
		expect(authorize.searchParams.get('client_id')).toBe(`${ORIGIN}/oauth/resend/client.json`);
		const stored = db.raw.prepare("SELECT value FROM instance_settings WHERE key = 'resend_connect_token'").get() as { value: string };
		expect(stored.value).not.toContain('refresh-1');
		expect(stored.value).not.toContain('access-1');
		expect(await readConnection(db)).toMatchObject({ clientId: `${ORIGIN}/oauth/resend/client.json`, domain: null, revoked: false });
	});

	it('refuse un retour qui ne correspond pas à la demande, ou trop tardif', async () => {
		const db = seed();
		await startConnect(db, { origin: ORIGIN, siteId: 's1', userId: 'u-owner' });
		await expect(finishConnect(db, SECRET, new URL(`${ORIGIN}/cb?code=code-ok&state=faux`), 'u-owner')).rejects.toThrow('inattendue');
		// La demande est consommée : un second essai ne passe pas non plus.
		await expect(finishConnect(db, SECRET, new URL(`${ORIGIN}/cb?code=code-ok&state=faux`), 'u-owner')).rejects.toThrow('Aucune connexion');

		const start = Date.now();
		const authorize = new URL(await startConnect(db, { origin: ORIGIN, siteId: 's1', userId: 'u-owner' }, start));
		const late = new URL(`${ORIGIN}/cb?code=code-ok&state=${authorize.searchParams.get('state')}&iss=https://api.resend.com`);
		await expect(finishConnect(db, SECRET, late, 'u-owner', start + 16 * 60_000)).rejects.toThrow('expirée');

		const other = new URL(await startConnect(db, { origin: ORIGIN, siteId: 's1', userId: 'u-owner' }));
		const stolen = new URL(`${ORIGIN}/cb?code=code-ok&state=${other.searchParams.get('state')}&iss=https://api.resend.com`);
		await expect(finishConnect(db, SECRET, stolen, 'u-autre')).rejects.toThrow('inattendue');

		// Retour qui ne vient pas de Resend (RFC 9207) : émetteur absent ou différent.
		for (const iss of ['', '&iss=https://evil.example']) {
			const next = new URL(await startConnect(db, { origin: ORIGIN, siteId: 's1', userId: 'u-owner' }));
			const forged = new URL(`${ORIGIN}/cb?code=code-ok&state=${next.searchParams.get('state')}${iss}`);
			await expect(finishConnect(db, SECRET, forged, 'u-owner')).rejects.toThrow('inattendue');
		}
		expect(await readConnection(db)).toBeNull();
	});

	it('renouvelle le jeton expiré une seule fois, même avec deux demandes simultanées', async () => {
		const db = seed();
		const start = Date.now();
		await connect(db, start);
		const later = start + 20 * 60_000;
		const [first, second] = await Promise.all([accessToken(db, SECRET, { now: later }), accessToken(db, SECRET, { now: later })]);
		expect(first).toBe(second);
		expect((await readConnection(db))?.revoked).toBe(false);
	});

	it('déclare le domaine, écrit ses DNS quand le site en a la main, puis envoie depuis noreply@', async () => {
		const db = seed();
		await connect(db);
		const writer = vi.fn(async () => true);
		const connection = await setupDomain(db, SECRET, 'galerie-exemple.fr', writer);
		expect(writer).toHaveBeenCalledWith('galerie-exemple.fr', [
			{ name: 'send.galerie-exemple.fr', type: 'MX', value: 'feedback-smtp.eu-west-1.amazonses.com', priority: 10, status: 'not_started' },
			{ name: 'send.galerie-exemple.fr', type: 'TXT', value: 'v=spf1 include:amazonses.com ~all', status: 'not_started' },
			{ name: 'resend._domainkey.galerie-exemple.fr', type: 'TXT', value: DKIM, status: 'not_started' }
		]);
		expect(connection.domain).toMatchObject({ name: 'galerie-exemple.fr', dns: 'written' });
		expect(api.calls).toContain('POST /domains/dom-1/verify');
		expect(canSend(connection)).toBe(false);
		await expect(sendViaResendConnect(db, SECRET, { to: 'a@exemple.fr', subject: 'S', html: '<p>x</p>', text: 'x' }, 'La Galerie')).rejects.toThrow('pas encore vérifié');

		api.domains[0].status = 'verified';
		await setupDomain(db, SECRET, 'galerie-exemple.fr', writer);
		expect(api.domains).toHaveLength(1);
		await sendViaResendConnect(db, SECRET, { to: 'a@exemple.fr', subject: 'S', html: '<p>x</p>', text: 'x', replyTo: 'v@exemple.fr' }, 'La "Galerie"');
		expect(api.sent[0]).toMatchObject({ from: 'La Galerie <noreply@galerie-exemple.fr>', to: 'a@exemple.fr', reply_to: 'v@exemple.fr' });
	});

	it('laisse Resend écrire les DNS quand le site n’en a pas la main', async () => {
		const db = seed();
		await connect(db);
		const connection = await setupDomain(db, SECRET, 'galerie-exemple.fr', async () => false);
		expect(connection.domain?.dns).toBe('provider');
	});

	it('signale un accès retiré chez Resend et ne casse pas en boucle', async () => {
		const db = seed();
		const start = Date.now();
		await connect(db, start);
		api.revoke();
		expect(await keepAlive(db, SECRET, start + 21 * 86_400_000)).toBe(true);
		expect((await readConnection(db))?.revoked).toBe(true);
		await expect(accessToken(db, SECRET)).rejects.toThrow('retiré');
	});

	it('demande de reconnecter quand Resend ne reconnaît plus le site (invalid_client)', async () => {
		const db = seed();
		const start = Date.now();
		await connect(db, start);
		const handler = api.handler;
		vi.stubGlobal(
			'fetch',
			vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
				new URL(String(input)).pathname === '/oauth/token' ? Response.json({ error: 'invalid_client' }, { status: 401 }) : handler(input, init)
			)
		);
		expect(await keepAlive(db, SECRET, start + 21 * 86_400_000)).toBe(true);
		expect((await readConnection(db))?.revoked).toBe(true);
	});

	it('se déconnecte en retirant l’accès chez Resend', async () => {
		const db = seed();
		await connect(db);
		await disconnect(db, SECRET);
		expect(api.calls).toContain('POST /oauth/revoke');
		expect(await readConnection(db)).toBeNull();
		expect(db.raw.prepare("SELECT COUNT(*) AS n FROM instance_settings WHERE key LIKE 'resend_connect%'").get()).toEqual({ n: 0 });
	});

	it('ne garde que les enregistrements d’envoi, en noms complets', () => {
		expect(mailRecords('exemple.fr', [{ record: 'Tracking', name: 'links', type: 'CNAME', value: 'x', status: 'pending' }])).toEqual([]);
		expect(mailRecords('exemple.fr', [{ record: 'DKIM', name: 'resend._domainkey.exemple.fr', type: 'TXT', value: DKIM, status: 'pending' }])[0].name).toBe(
			'resend._domainkey.exemple.fr'
		);
	});

	it('conserve un chemin de retour relatif sûr et rejette les URL externes', async () => {
		const db = seed();
		await startConnect(db, { origin: ORIGIN, siteId: 'site-1', userId: 'user-1', returnTo: '/setup?step=email' });
		expect(await pendingReturnTo(db)).toBe('/setup?step=email');

		await startConnect(db, { origin: ORIGIN, siteId: 'site-1', userId: 'user-1', returnTo: 'https://evil.example/phish' });
		expect(await pendingReturnTo(db)).toBeNull();

		await startConnect(db, { origin: ORIGIN, siteId: 'site-1', userId: 'user-1', returnTo: '//evil.example/phish' });
		expect(await pendingReturnTo(db)).toBeNull();
	});
});
