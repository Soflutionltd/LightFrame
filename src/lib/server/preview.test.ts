import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:workers';
import {
	ASSISTANT_PREVIEW_TTL_MS,
	MEMBER_WATCH_MS,
	SHORT_PREVIEW_RENEW_BEFORE_MS,
	PREVIEW_COOKIE,
	PREVIEW_LINK_TTL_MS,
	createPreviewToken,
	previewAccessUntil,
	previewLandingPath,
	previewLinkAccessUntil,
	previewRevocations,
	resolvePreview,
	revokeAssistantPreviewLinks,
	renewPreviewSession,
	revokePreviewLinks,
	verifyPreviewToken
} from './preview';
import { getServerD1 } from '#lib/db/server.js';
import { memoryD1 } from '../../test/memory-d1';

vi.mock('#lib/db/server.js', () => ({ getServerD1: vi.fn(() => null) }));

const SECRET = 'x'.repeat(40);
env.BETTER_AUTH_SECRET = SECRET;

const everything = (at: number) => ({ all: at, assistant: null });

afterEach(() => {
	vi.useRealTimers();
	vi.mocked(getServerD1).mockReturnValue(null);
	env.BETTER_AUTH_SECRET = SECRET;
});

describe('liens d’aperçu signés', () => {
	it('accepte un jeton valide pour son site', async () => {
		const { token, expiresAt } = await createPreviewToken('site-a');
		const verified = await verifyPreviewToken(token, 'site-a');
		expect(verified?.getTime()).toBe(Math.floor(expiresAt.getTime() / 1000) * 1000);
	});

	it('refuse le jeton d’un autre site', async () => {
		const { token } = await createPreviewToken('site-a');
		expect(await verifyPreviewToken(token, 'site-b')).toBeNull();
	});

	it('refuse un jeton modifié', async () => {
		const { token } = await createPreviewToken('site-a');
		const [site, exp, sig] = token.split('.');
		const later = `${site}.${Number(exp) + 3600}.${sig}`;
		expect(await verifyPreviewToken(later, 'site-a')).toBeNull();
	});

	it('refuse un jeton signé avec un autre secret', async () => {
		const { token } = await createPreviewToken('site-a');
		env.BETTER_AUTH_SECRET = 'y'.repeat(40);
		expect(await verifyPreviewToken(token, 'site-a')).toBeNull();
	});

	it('refuse un jeton expiré', async () => {
		const { token } = await createPreviewToken('site-a');
		vi.useFakeTimers();
		vi.setSystemTime(Date.now() + PREVIEW_LINK_TTL_MS + 1000);
		expect(await verifyPreviewToken(token, 'site-a')).toBeNull();
	});

	it('refuse les jetons malformés', async () => {
		for (const bad of ['', 'abc', 'site-a.', 'site-a.123', 'site-a.nope.sig', '..']) {
			expect(await verifyPreviewToken(bad, 'site-a')).toBeNull();
		}
	});

	it('un lien court expire à la durée demandée', async () => {
		const { token } = await createPreviewToken('site-a', ASSISTANT_PREVIEW_TTL_MS);
		expect(await verifyPreviewToken(token, 'site-a')).not.toBeNull();
		vi.useFakeTimers();
		vi.setSystemTime(Date.now() + ASSISTANT_PREVIEW_TTL_MS + 1000);
		expect(await verifyPreviewToken(token, 'site-a')).toBeNull();
	});

	it('refuse un lien fabriqué avant le dernier retrait du site, accepte celui fabriqué après', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
		const before = (await createPreviewToken('site-a')).token;
		const revokedAt = Date.now();
		vi.setSystemTime(new Date('2026-12-01T10:00:01Z'));
		const after = (await createPreviewToken('site-a')).token;

		expect(await verifyPreviewToken(before, 'site-a')).not.toBeNull();
		expect(await verifyPreviewToken(before, 'site-a', everything(revokedAt))).toBeNull();
		expect(await verifyPreviewToken(after, 'site-a', everything(revokedAt))).not.toBeNull();
		// Fabriqué à l'instant même du retrait : retiré aussi, dans le doute.
		vi.setSystemTime(revokedAt);
		const same = (await createPreviewToken('site-a')).token;
		vi.setSystemTime(new Date('2026-12-01T10:00:02Z'));
		expect(await verifyPreviewToken(same, 'site-a', everything(revokedAt))).toBeNull();
	});

	it('un lien de l’ancien format reste valable tant que rien n’a été retiré, plus après', async () => {
		const exp = Math.floor((Date.now() + 60_000) / 1000);
		const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(`lf-preview:${env.BETTER_AUTH_SECRET}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
		const signed = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`site-a.${exp}`));
		const legacy = `site-a.${exp}.${btoa(String.fromCharCode(...new Uint8Array(signed))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
		expect(await verifyPreviewToken(legacy, 'site-a')).not.toBeNull();
		expect(await verifyPreviewToken(legacy, 'site-a', everything(Date.now() - 86_400_000))).toBeNull();
		expect(await verifyPreviewToken(legacy, 'site-a', { all: null, assistant: Date.now() - 86_400_000 })).toBeNull();
	});

	it('ne laisse pas un instant de fabrication trafiqué passer la signature', async () => {
		const { token } = await createPreviewToken('site-a');
		const parts = token.split('.');
		const forged = [parts[0], parts[1], String(Date.now() + 3_600_000), parts[3]].join('.');
		expect(await verifyPreviewToken(forged, 'site-a')).toBeNull();
		expect(await verifyPreviewToken(`site-a.${parts[1]}.${parts[3]}`, 'site-a')).toBeNull();
	});

	it('lit un identifiant de site qui contient des points, sans le confondre avec un autre', async () => {
		const { token } = await createPreviewToken('site.a.b');
		expect(await verifyPreviewToken(token, 'site.a.b')).not.toBeNull();
		expect(await verifyPreviewToken(token, 'site.a')).toBeNull();
		expect(await verifyPreviewToken(token, 'site')).toBeNull();
	});

	it('ne signe rien sans secret', async () => {
		delete env.BETTER_AUTH_SECRET;
		await expect(createPreviewToken('site-a')).rejects.toThrow();
	});
});

describe('page ouverte après l’entrée en aperçu', () => {
	it('garde un chemin du site, avec ses paramètres', () => {
		expect(previewLandingPath('/artistes/hom-nguyen')).toBe('/artistes/hom-nguyen');
		expect(previewLandingPath('/contact?oeuvre=Icare')).toBe('/contact?oeuvre=Icare');
	});

	it('retombe sur l’accueil pour tout ce qui sort du site', () => {
		for (const outside of [null, '', 'contact', 'https://ailleurs.example/', '//ailleurs.example/', '/\\ailleurs.example', 'javascript:alert(1)', '/.//ailleurs.example', '/%2e//ailleurs.example', '/a/..//ailleurs.example', '/./\\ailleurs.example', '/a/%2e%2e//ailleurs.example', '/\t/ailleurs.example']) {
			expect(previewLandingPath(outside)).toBe('/');
		}
	});
});

describe('droit de suivre un brouillon en direct', () => {
	const cookie = (value?: string) => ({ get: (name: string) => (name === PREVIEW_COOKIE ? value : undefined) });
	const member = async () => true;
	const stranger = async () => false;
	const signedIn = (expiresAt: number) => ({ user: { id: 'ana' }, session: { expiresAt: new Date(expiresAt) } }) as unknown as App.Locals;

	it('refuse sans cookie d’aperçu', async () => {
		expect(await previewAccessUntil(cookie(), signedIn(Date.now() + 3_600_000), 'site-a', member)).toBeNull();
	});

	it('suit un lien d’aperçu par tranches, jamais au-delà de son expiration, pour son site seulement', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
		const { token } = await createPreviewToken('site-a', ASSISTANT_PREVIEW_TTL_MS);
		// Une tranche à la fois : un lien retiré entre-temps est refusé à la reconnexion suivante.
		expect(await previewAccessUntil(cookie(token), {} as App.Locals, 'site-a', stranger)).toBe(Date.now() + MEMBER_WATCH_MS);
		const short = await createPreviewToken('site-a', 5 * 60 * 1000);
		expect(await previewAccessUntil(cookie(short.token), {} as App.Locals, 'site-a', stranger)).toBe(short.expiresAt.getTime());
		expect(await previewAccessUntil(cookie(token), {} as App.Locals, 'site-b', stranger)).toBeNull();
	});

	it('refuse un compte connecté qui n’est pas membre du site de la page', async () => {
		expect(await previewAccessUntil(cookie('admin'), signedIn(Date.now() + 3_600_000), 'site-a', stranger)).toBeNull();
		expect(await previewAccessUntil(cookie('admin'), {} as App.Locals, 'site-a', member)).toBeNull();
	});

	it('borne la connexion d’un membre à sa session et à une durée courte', async () => {
		const now = Date.now();
		const long = await previewAccessUntil(cookie('admin'), signedIn(now + 24 * 3_600_000), 'site-a', member);
		expect(long).toBeGreaterThanOrEqual(now + MEMBER_WATCH_MS);
		expect(long).toBeLessThanOrEqual(Date.now() + MEMBER_WATCH_MS);
		const sessionEnd = now + 60_000;
		expect(await previewAccessUntil(cookie('admin'), signedIn(sessionEnd), 'site-a', member)).toBe(sessionEnd);
	});
});

describe('retrait des liens d’aperçu', () => {
	it('garde le dernier retrait du site, sans toucher aux autres sites', async () => {
		const db = memoryD1(['0043_preview_revocations.sql']);
		expect(await previewRevocations(db, 'site-a')).toEqual({ all: null, assistant: null });

		await revokePreviewLinks(db, 'site-a', 'user-1', new Date('2026-12-01T10:00:00Z'));
		await revokePreviewLinks(db, 'site-a', 'user-2', new Date('2026-12-01T11:00:00Z'));

		expect(await previewRevocations(db, 'site-a')).toEqual({ all: Date.parse('2026-12-01T11:00:00Z'), assistant: null });
		expect(await previewRevocations(db, 'site-b')).toEqual({ all: null, assistant: null });
		expect(db.raw.prepare('SELECT revoked_by FROM preview_revocations').all()).toEqual([{ revoked_by: 'user-2' }]);
	});

	it('un lien présenté après le retrait ne vaut plus rien, un lien neuf si', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
		const db = memoryD1(['0043_preview_revocations.sql']);
		vi.mocked(getServerD1).mockReturnValue(db as unknown as ReturnType<typeof getServerD1>);
		const old = (await createPreviewToken('site-a')).token;
		const other = (await createPreviewToken('site-b')).token;
		expect(await previewLinkAccessUntil(old, 'site-a')).not.toBeNull();

		vi.setSystemTime(new Date('2026-12-01T10:05:00Z'));
		await revokePreviewLinks(db, 'site-a', 'user-1');
		vi.setSystemTime(new Date('2026-12-01T10:05:01Z'));
		const fresh = (await createPreviewToken('site-a')).token;

		expect(await previewLinkAccessUntil(old, 'site-a')).toBeNull();
		expect(await previewLinkAccessUntil(fresh, 'site-a')).not.toBeNull();
		expect(await previewLinkAccessUntil(other, 'site-b')).not.toBeNull();
		// Le suivi en direct d'un lien retiré s'arrête aussi.
		const cookies = { get: () => old } as unknown as Parameters<typeof previewAccessUntil>[0];
		expect(await previewAccessUntil(cookies, {} as App.Locals, 'site-a', async () => false)).toBeNull();
	});

	it('écarter un assistant retire ses liens courts, pas les liens partagés à des personnes', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
		const db = memoryD1(['0043_preview_revocations.sql']);
		vi.mocked(getServerD1).mockReturnValue(db as unknown as ReturnType<typeof getServerD1>);
		const shared = (await createPreviewToken('site-a')).token;
		const assistant = (await createPreviewToken('site-a', ASSISTANT_PREVIEW_TTL_MS)).token;
		const elsewhere = (await createPreviewToken('site-c', ASSISTANT_PREVIEW_TTL_MS)).token;

		vi.setSystemTime(new Date('2026-12-01T10:05:00Z'));
		await revokeAssistantPreviewLinks(db, ['site-a', 'site-b']);
		vi.setSystemTime(new Date('2026-12-01T10:05:01Z'));

		expect(await previewLinkAccessUntil(assistant, 'site-a')).toBeNull();
		expect(await previewLinkAccessUntil(shared, 'site-a')).not.toBeNull();
		expect(await previewLinkAccessUntil(elsewhere, 'site-c')).not.toBeNull();
		expect(await previewRevocations(db, 'site-b')).toEqual({ all: null, assistant: Date.parse('2026-12-01T10:05:00Z') });
		const fresh = (await createPreviewToken('site-a', ASSISTANT_PREVIEW_TTL_MS)).token;
		expect(await previewLinkAccessUntil(fresh, 'site-a')).not.toBeNull();

		// Le retrait de tous les liens garde celui des assistants, et inversement.
		await revokePreviewLinks(db, 'site-a', 'user-1');
		expect((await previewRevocations(db, 'site-a')).assistant).toBe(Date.parse('2026-12-01T10:05:00Z'));
		vi.setSystemTime(new Date('2026-12-01T10:05:02Z'));
		expect(await previewLinkAccessUntil(shared, 'site-a')).toBeNull();
	});

	it('une date de retrait illisible retire tout, dans le doute', async () => {
		const db = memoryD1(['0043_preview_revocations.sql']);
		vi.mocked(getServerD1).mockReturnValue(db as unknown as ReturnType<typeof getServerD1>);
		const { token } = await createPreviewToken('site-a');
		db.raw.prepare("INSERT INTO preview_revocations (site_id, revoked_at) VALUES ('site-a', 'hier')").run();
		expect(await previewLinkAccessUntil(token, 'site-a')).toBeNull();
	});
});

describe('renouvellement de session par lien', () => {
	it('émet un jeton court neuf quand il expire bientôt', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
		const { token } = await createPreviewToken('site-a', ASSISTANT_PREVIEW_TTL_MS);
		vi.setSystemTime(Date.now() + ASSISTANT_PREVIEW_TTL_MS - SHORT_PREVIEW_RENEW_BEFORE_MS + 60_000);
		const jar = new Map<string, string>();
		jar.set(PREVIEW_COOKIE, token);
		const cookies = {
			get: (name: string) => jar.get(name),
			set: (name: string, value: string) => void jar.set(name, value),
			getAll: () => [],
			delete: () => {},
			parse: () => {},
			serialize: () => ''
		} as unknown as import('@sveltejs/kit').Cookies;
		const renewed = await renewPreviewSession(cookies, new URL('https://site.test/'), 'site-a');
		expect(renewed?.rotated).toBe(true);
		expect(jar.get(PREVIEW_COOKIE)).not.toBe(token);
	});
});

describe('entrée en aperçu d’un administrateur connecté', () => {
	function event(query: string, dest: string | null) {
		const jar = new Map<string, string>();
		const headers = new Headers(dest ? { 'sec-fetch-dest': dest } : {});
		return {
			jar,
			event: {
				url: new URL(`https://site.test/${query}`),
				request: new Request('https://site.test/', { headers }),
				cookies: {
					get: (name: string) => jar.get(name),
					set: (name: string, value: string) => void jar.set(name, value),
					delete: (name: string) => void jar.delete(name)
				} as unknown as import('@sveltejs/kit').Cookies,
				locals: { user: { id: 'u1' } } as unknown as App.Locals,
				setHeaders: () => {}
			}
		};
	}

	it('retient l’aperçu ouvert par une page entière (bouton « Aperçu »)', async () => {
		const { jar, event: e } = event('?lf-preview=1', 'document');
		expect(await resolvePreview(e, 'site')).toBe(true);
		expect(jar.get(PREVIEW_COOKIE)).toBe('admin');
	});

	it('ne retient pas l’aperçu du cadre de l’éditeur', async () => {
		const { jar, event: e } = event('?lf-preview=1&lf-embed=1', 'iframe');
		expect(await resolvePreview(e, 'site')).toBe(true);
		expect(jar.has(PREVIEW_COOKIE)).toBe(false);
	});

	it('ne retient pas l’aperçu d’une lecture de l’administration', async () => {
		const { jar, event: e } = event('?lf-preview=1', 'empty');
		expect(await resolvePreview(e, 'site')).toBe(true);
		expect(jar.has(PREVIEW_COOKIE)).toBe(false);
	});

	it('quitte l’aperçu avec lf-preview=0', async () => {
		const { jar, event: e } = event('?lf-preview=0', 'document');
		jar.set(PREVIEW_COOKIE, 'admin');
		expect(await resolvePreview(e, 'site')).toBe(false);
		expect(jar.has(PREVIEW_COOKIE)).toBe(false);
	});

	it('autorise le suivi live via le jeton signé en paramètre sans cookie tiers', async () => {
		const { token } = await createPreviewToken('site', 60_000);
		const emptyJar = { get: () => undefined };
		const until = await previewAccessUntil(emptyJar, {} as App.Locals, 'site', async () => false, token);
		expect(until).not.toBeNull();
		const wrongSite = await previewAccessUntil(emptyJar, {} as App.Locals, 'other-site', async () => false, token);
		expect(wrongSite).toBeNull();
	});
});
