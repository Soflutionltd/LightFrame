import { afterEach, describe, expect, it, vi } from 'vitest';
import { hashPassword as betterAuthHash, verifyPassword as betterAuthVerify } from 'better-auth/crypto';
import { portableHash, portableVerify } from './password-hash';

afterEach(() => {
	vi.doUnmock('better-auth/crypto');
	vi.resetModules();
});

describe('hachage des mots de passe', () => {
	it('le calcul en JavaScript lit les empreintes de Better Auth, et inversement', async () => {
		const native = await betterAuthHash('Motdepasse-Essai1');
		expect(await portableVerify({ hash: native, password: 'Motdepasse-Essai1' })).toBe(true);
		expect(await portableVerify({ hash: native, password: 'Motdepasse-Essai2' })).toBe(false);

		const portable = await portableHash('Motdepasse-Essai1');
		expect(portable).toMatch(/^[0-9a-f]{32}:[0-9a-f]{128}$/);
		expect(await betterAuthVerify({ hash: portable, password: 'Motdepasse-Essai1' })).toBe(true);
	});

	it('bascule sur le calcul en JavaScript quand le moteur n’a pas scrypt (celld)', async () => {
		const missing = Object.assign(new Error('The scrypt method is not implemented'), { code: 'ERR_METHOD_NOT_IMPLEMENTED' });
		const nativeHash = vi.fn(async () => Promise.reject(missing));
		const nativeVerify = vi.fn(async () => Promise.reject(missing));
		vi.doMock('better-auth/crypto', async (original) => ({
			...(await original<typeof import('better-auth/crypto')>()),
			hashPassword: nativeHash,
			verifyPassword: nativeVerify
		}));
		const { hashPassword, verifyPassword } = await import('./password-hash');

		const hash = await hashPassword('Motdepasse-Essai1');
		expect(await verifyPassword({ hash, password: 'Motdepasse-Essai1' })).toBe(true);
		expect(await verifyPassword({ hash, password: 'autre' })).toBe(false);
		// Une fois l'absence constatée, le calcul natif n'est plus retenté.
		expect(nativeHash).toHaveBeenCalledTimes(1);
		expect(nativeVerify).toHaveBeenCalledTimes(0);
		expect(await betterAuthVerify({ hash, password: 'Motdepasse-Essai1' })).toBe(true);
	});

	it('ne masque pas une autre erreur du calcul natif', async () => {
		vi.doMock('better-auth/crypto', async (original) => ({
			...(await original<typeof import('better-auth/crypto')>()),
			hashPassword: vi.fn(async () => Promise.reject(new Error('panne'))),
			verifyPassword: vi.fn(async () => Promise.reject(new Error('panne')))
		}));
		const { hashPassword, verifyPassword } = await import('./password-hash');
		await expect(hashPassword('x')).rejects.toThrow('panne');
		await expect(verifyPassword({ hash: 'a:b', password: 'x' })).rejects.toThrow('panne');
	});
});
