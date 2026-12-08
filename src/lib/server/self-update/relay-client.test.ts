import { describe, expect, it, vi } from 'vitest';
import {
	DEFAULT_UPDATE_RELAY_URL,
	enqueueRelayUpdate,
	fetchRelayJobStatus,
	isRolloutWindowOpen,
	resolveUpdateRelayUrl,
	rolloutDelayMs
} from './relay-client.js';

describe('resolveUpdateRelayUrl', () => {
	it('utilise le relais officiel par défaut, autorise direct/off et une URL HTTPS personnalisée', () => {
		expect(resolveUpdateRelayUrl(undefined)).toBe(DEFAULT_UPDATE_RELAY_URL);
		expect(resolveUpdateRelayUrl('')).toBe(DEFAULT_UPDATE_RELAY_URL);
		expect(resolveUpdateRelayUrl('direct')).toBeNull();
		expect(resolveUpdateRelayUrl('OFF')).toBeNull();
		expect(resolveUpdateRelayUrl('https://relay.example.com/')).toBe('https://relay.example.com');
		// Refuse une URL non HTTPS.
		expect(resolveUpdateRelayUrl('http://relay.example.com')).toBe(DEFAULT_UPDATE_RELAY_URL);
	});
});

describe('rolloutDelayMs & isRolloutWindowOpen', () => {
	it('calcule un délai déterministe borné par la fenêtre de déploiement', () => {
		const delayA = rolloutDelayMs('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'site-a', 7_200_000);
		const delayB = rolloutDelayMs('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'site-a', 7_200_000);
		expect(delayA).toBe(delayB);
		expect(delayA).toBeGreaterThanOrEqual(0);
		expect(delayA).toBeLessThan(7_200_000);

		const published = '2026-12-08T10:00:00.000Z';
		const publishedMs = Date.parse(published);
		expect(isRolloutWindowOpen(published, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'site-a', publishedMs + delayA)).toBe(true);
		if (delayA > 0) {
			expect(isRolloutWindowOpen(published, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'site-a', publishedMs + delayA - 1)).toBe(false);
		}
	});
});

describe('enqueueRelayUpdate & fetchRelayJobStatus', () => {
	it('envoie la demande au relais et récupère le statut avec le jeton de tâche', async () => {
		const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = String(input);
			if (url.endsWith('/update')) {
				const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
				expect(body.accountId).toBe('0123456789abcdef0123456789abcdef');
				expect(body.workerName).toBe('my-site');
				expect(body.token).toBe('secret-token');
				return Response.json({ jobId: 'job-1', jobToken: 'tok-1', version: '1.9.0', status: 'queued' }, { status: 202 });
			}
			if (url.endsWith('/jobs/job-1')) {
				expect((init?.headers as Record<string, string>).authorization).toBe('Bearer tok-1');
				return Response.json({ id: 'job-1', version: '1.9.0', status: 'completed', conclusion: 'success', detail: null });
			}
			return new Response('not found', { status: 404 });
		});

		const enqueued = await enqueueRelayUpdate(
			'https://relay.example.com',
			{
				target: { accountId: '0123456789abcdef0123456789abcdef', workerName: 'my-site', token: 'secret-token' },
				installed: '1.8.1',
				appliedMigrations: ['0001_init.sql'],
				origin: 'https://my-site.example.com'
			},
			fetcher as unknown as typeof fetch
		);
		expect(enqueued).toEqual({ status: 'queued', version: '1.9.0', jobId: 'job-1', jobToken: 'tok-1' });

		const status = await fetchRelayJobStatus('https://relay.example.com', 'job-1', 'tok-1', fetcher as unknown as typeof fetch);
		expect(status?.conclusion).toBe('success');
	});
});
