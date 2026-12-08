import { describe, expect, it } from 'vitest';
import {
	ExtensionManifestError,
	expectedTablePrefix,
	isExtensionTableAllowed,
	validateExtensionPackageManifest
} from './contract.js';

describe('extension package manifest contract (apiVersion 1)', () => {
	it('validates a compiled external extension manifest and enforces SQL table namespace', () => {
		const manifest = validateExtensionPackageManifest({
			apiVersion: 1,
			id: 'booking-calendar',
			name: 'Réservations',
			version: '1.2.0',
			description: 'Gestion des créneaux de réservation.',
			author: 'Acme Studio',
			mode: 'compiled',
			minCoreVersion: '1.8.0',
			tablePrefix: 'ext_booking_calendar_',
			permissions: ['pages:read', 'collections:write'],
			entry: './index.ts'
		});
		expect(manifest.id).toBe('booking-calendar');
		expect(expectedTablePrefix('booking-calendar')).toBe('ext_booking_calendar_');
		expect(isExtensionTableAllowed('booking-calendar', 'ext_booking_calendar_slots')).toBe(true);
		expect(isExtensionTableAllowed('booking-calendar', 'users')).toBe(false);
		expect(isExtensionTableAllowed('booking-calendar', 'ext_other_slots')).toBe(false);
	});

	it('validates a satellite Worker extension manifest with same-host screens', () => {
		const manifest = validateExtensionPackageManifest({
			apiVersion: 1,
			id: 'crm-lite',
			name: 'CRM',
			version: '0.4.1',
			description: 'Suivi clients connecté à LightFrame.',
			author: 'MonApp',
			mode: 'satellite',
			permissions: ['site:read', 'collections:read'],
			screens: [{ label: 'Clients', path: '/admin/crm' }]
		});
		expect(manifest.screens).toEqual([{ label: 'Clients', path: '/admin/crm' }]);
	});

	it('rejects cross-origin screen paths, mismatched table prefixes, and unknown permissions', () => {
		expect(() =>
			validateExtensionPackageManifest({
				apiVersion: 1,
				id: 'evil',
				name: 'Evil',
				version: '1.0.0',
				description: 'Test',
				author: 'Test',
				mode: 'satellite',
				permissions: [],
				screens: [{ label: 'Oops', path: '//evil.example/admin' }]
			})
		).toThrow(ExtensionManifestError);

		expect(() =>
			validateExtensionPackageManifest({
				apiVersion: 1,
				id: 'booking',
				name: 'Booking',
				version: '1.0.0',
				description: 'Test',
				author: 'Test',
				mode: 'compiled',
				tablePrefix: 'pages_',
				permissions: []
			})
		).toThrow(ExtensionManifestError);

		expect(() =>
			validateExtensionPackageManifest({
				apiVersion: 1,
				id: 'booking',
				name: 'Booking',
				version: '1.0.0',
				description: 'Test',
				author: 'Test',
				mode: 'compiled',
				permissions: ['auth:admin']
			})
		).toThrow(ExtensionManifestError);
	});
});
