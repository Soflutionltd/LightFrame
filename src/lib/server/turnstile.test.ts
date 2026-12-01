import { describe, expect, it, vi } from 'vitest';
import { checkTurnstile } from './turnstile';

const env = { TURNSTILE_SECRET_KEY: 'secret' };

function reply(body: unknown, status = 200): typeof fetch {
	return vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
}

describe('checkTurnstile', () => {
	it('saute le contrôle sans secret configuré', async () => {
		const fetchFn = reply({ success: true });
		expect(await checkTurnstile({ env: {}, token: 'tok', remoteIp: null, fetchFn })).toBe('skipped');
		expect(fetchFn).not.toHaveBeenCalled();
	});

	it('garde la demande en non vérifiée sans jeton (widget non chargé)', async () => {
		const fetchFn = reply({ success: true });
		expect(await checkTurnstile({ env, token: '', remoteIp: null, fetchFn })).toBe('unverified');
		expect(fetchFn).not.toHaveBeenCalled();
	});

	it('valide un jeton accepté par Cloudflare', async () => {
		const fetchFn = reply({ success: true });
		expect(await checkTurnstile({ env, token: 'tok', remoteIp: '1.2.3.4', fetchFn })).toBe('passed');
		const body = (fetchFn as ReturnType<typeof vi.fn>).mock.calls[0][1].body as FormData;
		expect(body.get('secret')).toBe('secret');
		expect(body.get('response')).toBe('tok');
		expect(body.get('remoteip')).toBe('1.2.3.4');
	});

	it('refuse un jeton invalide ou rejoué', async () => {
		for (const code of ['invalid-input-response', 'timeout-or-duplicate']) {
			const fetchFn = reply({ success: false, 'error-codes': [code] });
			expect(await checkTurnstile({ env, token: 'tok', remoteIp: null, fetchFn })).toBe('rejected');
		}
	});

	it('ne refuse pas le visiteur quand la panne vient de Cloudflare ou de la configuration', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const cases: (typeof fetch)[] = [
			reply({ success: false, 'error-codes': ['internal-error'] }),
			reply({ success: false, 'error-codes': ['invalid-input-secret'] }),
			reply({}, 503),
			vi.fn(async () => {
				throw new TypeError('network down');
			}) as unknown as typeof fetch
		];
		for (const fetchFn of cases) {
			expect(await checkTurnstile({ env, token: 'tok', remoteIp: null, fetchFn })).toBe('unverified');
		}
	});
});
