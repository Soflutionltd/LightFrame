import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = {
	siteInstance: true,
	writable: true,
	installed: '1.2.0',
	latest: {
		version: '1.3.0',
		name: 'v1.3.0',
		notes: 'Bug fixes',
		publishedAt: '2026-12-10T10:00:00Z',
		url: 'https://github.com/Soflutionltd/lightframe-releases/releases/tag/v1.3.0'
	}
};

class MockValidationError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ManualUpdateValidationError';
	}
}

const requireSiteAccess = vi.fn(async () => ({ site: { id: 'site-1' }, role: 'admin', userId: 'u-1' }));
const requestUpdate = vi.fn(async () => ({ savedToken: false }));
const loadAdminUpdateSummary = vi.fn(async () => ({
	installed: state.installed,
	latest: null,
	latestNotes: null,
	kind: null,
	mode: 'manual' as const,
	autoUpdate: false,
	canUpdate: true,
	writable: state.writable,
	selfUpdateConfig: null,
	activeRun: null
}));
const rememberPublicOrigin = vi.fn(async () => undefined);

vi.mock('#lib/server/site-loader.js', () => ({
	isSiteInstance: () => state.siteInstance
}));

vi.mock('#lib/db/server.js', () => ({
	hasD1: () => state.writable
}));

vi.mock('#lib/server/site-access.js', () => ({
	requireSiteAccess
}));

vi.mock('#lib/server/updates.js', () => ({
	fetchLatestRelease: async () => state.latest,
	installedVersion: () => state.installed,
	loadAdminUpdateSummary,
	ManualUpdateValidationError: MockValidationError,
	rememberPublicOrigin,
	requestUpdate
}));

const { GET, POST } = await import('./+server.js');

function makeEvent(method: string, body?: Record<string, unknown>) {
	return {
		params: { siteId: 'site-1' },
		locals: { user: { id: 'u-1' } },
		url: new URL('https://mon-site.example/api/sites/site-1/updates'),
		request: new Request('https://mon-site.example/api/sites/site-1/updates', {
			method,
			headers: body ? { 'content-type': 'application/json' } : undefined,
			body: body ? JSON.stringify(body) : undefined
		})
	} as unknown as Parameters<typeof POST>[0];
}

beforeEach(() => {
	state.siteInstance = true;
	state.writable = true;
	state.installed = '1.2.0';
	state.latest = {
		version: '1.3.0',
		name: 'v1.3.0',
		notes: 'Bug fixes',
		publishedAt: '2026-12-10T10:00:00Z',
		url: 'https://github.com/Soflutionltd/lightframe-releases/releases/tag/v1.3.0'
	};
	requireSiteAccess.mockClear();
	requestUpdate.mockReset();
	requestUpdate.mockResolvedValue({ savedToken: false });
	loadAdminUpdateSummary.mockClear();
	rememberPublicOrigin.mockClear();
});

describe('/api/sites/[siteId]/updates', () => {
	it('refuse GET et POST hors instance dédiée', async () => {
		state.siteInstance = false;
		const getRes = await GET(makeEvent('GET') as unknown as Parameters<typeof GET>[0]);
		const postRes = await POST(makeEvent('POST', {}));
		expect(getRes.status).toBe(403);
		expect(postRes.status).toBe(403);
		expect(requireSiteAccess).not.toHaveBeenCalled();
	});

	it('transmet un jeton ponctuel sans le mémoriser par défaut', async () => {
		const res = await POST(
			makeEvent('POST', {
				token: 'cf-one-shot-token',
				accountId: '4fbe21cb1985930fcedf8382b4f73b54',
				workerName: 'mon-site',
				remember: false
			})
		);

		expect(res.status).toBe(200);
		expect(requireSiteAccess).toHaveBeenCalledWith({ locals: { user: { id: 'u-1' } } }, 'site-1', 'admin');
		expect(requestUpdate).toHaveBeenCalledWith('1.3.0', 'https://mon-site.example', {
			credentials: {
				token: 'cf-one-shot-token',
				accountId: '4fbe21cb1985930fcedf8382b4f73b54',
				workerName: 'mon-site',
				remember: false
			}
		});
		const json = (await res.json()) as { requested: string; savedToken: boolean };
		expect(json.requested).toBe('1.3.0');
		expect(json.savedToken).toBe(false);
	});

	it('renvoie 400 quand la validation du jeton échoue', async () => {
		requestUpdate.mockRejectedValueOnce(new MockValidationError('Jeton invalide'));
		const res = await POST(makeEvent('POST', { token: 'bad-token' }));
		expect(res.status).toBe(400);
		const json = (await res.json()) as { error: string };
		expect(json.error).toBe('Jeton invalide');
	});

	it('renvoie 400 si l’instance est déjà à jour', async () => {
		state.installed = '1.3.0';
		const res = await POST(makeEvent('POST', {}));
		expect(res.status).toBe(400);
		expect(requestUpdate).not.toHaveBeenCalled();
	});

	it('propage le refus d’accès si le membre n’est pas administrateur', async () => {
		requireSiteAccess.mockRejectedValueOnce(new Error('Forbidden'));
		await expect(POST(makeEvent('POST', { token: 'cf-token' }))).rejects.toThrow('Forbidden');
		expect(requestUpdate).not.toHaveBeenCalled();
	});

	it('transmet remember=true pour mémoriser le jeton lorsque demandé', async () => {
		requestUpdate.mockResolvedValueOnce({ savedToken: true });
		const res = await POST(
			makeEvent('POST', {
				token: 'cf-saved-token',
				accountId: '4fbe21cb1985930fcedf8382b4f73b54',
				workerName: 'mon-site',
				remember: true
			})
		);

		expect(res.status).toBe(200);
		expect(requestUpdate).toHaveBeenCalledWith('1.3.0', 'https://mon-site.example', {
			credentials: {
				token: 'cf-saved-token',
				accountId: '4fbe21cb1985930fcedf8382b4f73b54',
				workerName: 'mon-site',
				remember: true
			}
		});
		const json = (await res.json()) as { savedToken: boolean };
		expect(json.savedToken).toBe(true);
	});
});
