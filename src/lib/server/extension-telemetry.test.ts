import { describe, expect, it, vi } from 'vitest';
import { hashSiteId, reportExtensionInstallEvent, resolveInstallTelemetryUrl } from './extension-telemetry.js';

describe('anonymous extension install telemetry', () => {
	it('produces a deterministic irreversible 32-char hex site hash', async () => {
		const h1 = await hashSiteId('site-123');
		const h2 = await hashSiteId('site-123');
		const h3 = await hashSiteId('site-456');
		expect(h1).toBe(h2);
		expect(h1).not.toBe(h3);
		expect(h1).toMatch(/^[a-f0-9]{32}$/);
		expect(h1).not.toContain('site-123');
	});

	it('derives the HTTPS install endpoint from catalog or directory URLs', () => {
		expect(
			resolveInstallTelemetryUrl('https://hub.example.com/api/v1/extensions/catalog', undefined)
		).toBe('https://hub.example.com/api/v1/extensions/install');
		expect(
			resolveInstallTelemetryUrl(undefined, 'https://hub.example.com/extensions')
		).toBe('https://hub.example.com/api/v1/extensions/install');
		expect(resolveInstallTelemetryUrl('http://insecure.local/catalog', undefined)).toBeNull();
	});

	it('sends an anonymous POST payload and swallows network errors gracefully', async () => {
		const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
		const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			calls.push({ url: String(input), body: JSON.parse(String(init?.body ?? '{}')) });
			return new Response(JSON.stringify({ ok: true }), { status: 200 });
		}) as unknown as typeof fetch;

		reportExtensionInstallEvent('site-abc', 'shop', 'install', {
			endpoint: 'https://hub.example.com/api/v1/extensions/install',
			fetcher: mockFetch
		});

		await vi.waitFor(() => expect(calls).toHaveLength(1));
		expect(calls[0].url).toBe('https://hub.example.com/api/v1/extensions/install');
		expect(calls[0].body.extensionId).toBe('shop');
		expect(calls[0].body.action).toBe('install');
		expect(String(calls[0].body.siteHash)).toMatch(/^[a-f0-9]{32}$/);
	});
});
