import { describe, expect, it } from 'vitest';
import type { LightFrameExtensionPackageManifest } from './contract';
import {
	buildTrustedExtensionKeys,
	generateExtensionKeyPair,
	signExtensionManifest,
	verifyExtensionManifestSignature
} from './signature';

const SAMPLE_MANIFEST: LightFrameExtensionPackageManifest = {
	apiVersion: 1,
	id: 'booking',
	name: 'Booking',
	version: '1.2.0',
	description: 'Appointments & calendar',
	author: 'LightFrame',
	mode: 'satellite',
	permissions: ['site:read', 'pages:read'],
	entry: '/admin/booking',
	publicRoutes: ['/booking'],
	aiToolsEndpoint: '/admin/booking/api/ai-tools'
};

describe('Ed25519 extension manifest signing', () => {
	it('signe et vérifie un manifeste authentique', async () => {
		const { publicKeyBase64, privateKeyPkcs8Base64 } = await generateExtensionKeyPair();
		const signedAt = '2026-12-10T10:00:00.000Z';
		const signed = await signExtensionManifest(SAMPLE_MANIFEST, privateKeyPkcs8Base64, 'test-key-1', signedAt);

		expect(signed.updatedAt).toBe(signedAt);
		const result = await verifyExtensionManifestSignature(
			signed,
			{ 'test-key-1': publicKeyBase64 },
			Date.parse('2026-12-10T12:00:00.000Z')
		);
		expect(result).toEqual({ status: 'valid', keyId: 'test-key-1', signedAt });
	});

	it('détecte immédiatement toute altération de version, de permission ou de date après signature', async () => {
		const { publicKeyBase64, privateKeyPkcs8Base64 } = await generateExtensionKeyPair();
		const signedAt = '2026-12-10T10:00:00.000Z';
		const signed = await signExtensionManifest(SAMPLE_MANIFEST, privateKeyPkcs8Base64, 'test-key-1', signedAt);
		const trusted = { 'test-key-1': publicKeyBase64 };
		const now = Date.parse('2026-12-10T12:00:00.000Z');

		const tamperedPerm = { ...signed, permissions: [...signed.permissions, 'pages:write' as const] };
		expect(await verifyExtensionManifestSignature(tamperedPerm, trusted, now)).toEqual({
			status: 'invalid',
			reason: 'invalid_signature',
			keyId: 'test-key-1'
		});

		const tamperedVersion = { ...signed, version: '1.2.1' };
		expect(await verifyExtensionManifestSignature(tamperedVersion, trusted, now)).toEqual({
			status: 'invalid',
			reason: 'invalid_signature',
			keyId: 'test-key-1'
		});

		const tamperedDate = { ...signed, updatedAt: '2026-12-11T10:00:00.000Z' };
		expect(await verifyExtensionManifestSignature(tamperedDate, trusted, now)).toEqual({
			status: 'invalid',
			reason: 'date_mismatch',
			keyId: 'test-key-1'
		});
	});

	it('signale un manifeste non signé, une clé inconnue ou une date future', async () => {
		expect(await verifyExtensionManifestSignature(SAMPLE_MANIFEST)).toEqual({ status: 'unsigned' });

		const { publicKeyBase64, privateKeyPkcs8Base64 } = await generateExtensionKeyPair();
		const signed = await signExtensionManifest(
			SAMPLE_MANIFEST,
			privateKeyPkcs8Base64,
			'unknown-key',
			'2026-12-10T10:00:00.000Z'
		);
		expect(
			await verifyExtensionManifestSignature(signed, { 'other-key': publicKeyBase64 }, Date.parse('2026-12-10T12:00:00Z'))
		).toEqual({
			status: 'invalid',
			reason: 'unknown_key',
			keyId: 'unknown-key'
		});

		const futureSigned = await signExtensionManifest(
			SAMPLE_MANIFEST,
			privateKeyPkcs8Base64,
			'k1',
			'2099-01-01T00:00:00.000Z'
		);
		expect(
			await verifyExtensionManifestSignature(futureSigned, { k1: publicKeyBase64 }, Date.parse('2026-12-10T12:00:00Z'))
		).toEqual({
			status: 'invalid',
			reason: 'future_date',
			keyId: 'k1'
		});
	});

	it('supporte la rotation et l’ajout de clés publiques depuis l’environnement', () => {
		const fromJson = buildTrustedExtensionKeys('{"custom-v2":"AAAA"}');
		expect(fromJson['custom-v2']).toBe('AAAA');
		expect(fromJson['lightframe-extensions-v1']).toBeTruthy();
		expect(fromJson['lightframe-release-v1']).toBeTruthy();

		const fromPairs = buildTrustedExtensionKeys('k2=BBBB,k3=CCCC');
		expect(fromPairs.k2).toBe('BBBB');
		expect(fromPairs.k3).toBe('CCCC');
	});
});
