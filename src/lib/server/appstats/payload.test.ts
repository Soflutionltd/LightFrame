import { describe, expect, it } from 'vitest';
import { appEventSchema } from './payload';

const ok = (value: unknown) => appEventSchema.safeParse(value).success;

describe('corps d’un événement d’application', () => {
	it('accepte une ouverture, un écran et un événement nommé', () => {
		expect(ok({ type: 'open', platform: 'ios' })).toBe(true);
		expect(ok({ type: 'screen', name: 'accueil', platform: 'android' })).toBe(true);
		expect(
			ok({
				type: 'event',
				name: 'inscription_terminee',
				label: 'Formule annuelle',
				platform: 'ios',
				app_version: '2.4.1+312',
				os_version: '18.1.1',
				language: 'fr-FR'
			})
		).toBe(true);
		expect(ok({ type: 'screen', name: 'reglages/compte.v2-beta_1', platform: 'ios' })).toBe(true);
	});

	it('refuse un type ou une plateforme inconnus', () => {
		expect(ok({ type: 'pageview', name: 'accueil', platform: 'ios' })).toBe(false);
		expect(ok({ type: 'screen', name: 'accueil', platform: 'web' })).toBe(false);
		expect(ok({ type: 'screen', name: 'accueil' })).toBe(false);
		expect(ok({ name: 'accueil', platform: 'ios' })).toBe(false);
	});

	it('exige un nom restreint pour un écran ou un événement', () => {
		expect(ok({ type: 'screen', platform: 'ios' })).toBe(false);
		expect(ok({ type: 'event', name: '', platform: 'ios' })).toBe(false);
		for (const name of ['Accueil', 'écran', 'mon écran', 'a?b', 'a:b', 'x'.repeat(65)]) {
			expect(ok({ type: 'screen', name, platform: 'ios' }), name).toBe(false);
		}
		expect(ok({ type: 'screen', name: 'x'.repeat(64), platform: 'ios' })).toBe(true);
	});

	it('borne le libellé et les versions', () => {
		expect(ok({ type: 'event', name: 'achat', label: 'x'.repeat(120), platform: 'ios' })).toBe(true);
		expect(ok({ type: 'event', name: 'achat', label: 'x'.repeat(121), platform: 'ios' })).toBe(false);
		expect(ok({ type: 'open', platform: 'ios', app_version: '1.0 beta' })).toBe(false);
		expect(ok({ type: 'open', platform: 'ios', app_version: '1'.repeat(33) })).toBe(false);
		expect(ok({ type: 'open', platform: 'android', os_version: '<15>' })).toBe(false);
		expect(ok({ type: 'open', platform: 'ios', language: 'x'.repeat(36) })).toBe(false);
	});

	it('refuse tout identifiant d’appareil ou de personne, et tout champ inconnu', () => {
		for (const extra of ['device_id', 'user_id', 'idfa', 'advertising_id', 'email', 'site_id', 'ip']) {
			expect(ok({ type: 'screen', name: 'accueil', platform: 'ios', [extra]: 'abc' }), extra).toBe(false);
			expect(ok({ type: 'open', platform: 'ios', [extra]: 'abc' }), extra).toBe(false);
		}
		expect(ok({ type: 'open', platform: 'ios', name: 'accueil' })).toBe(false);
	});

	it('refuse ce qui n’est pas un objet, ou un lot', () => {
		expect(ok(null)).toBe(false);
		expect(ok('open')).toBe(false);
		expect(ok([{ type: 'open', platform: 'ios' }])).toBe(false);
	});
});
