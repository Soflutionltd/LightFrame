import { describe, expect, it } from 'vitest';
import { buildCloudflareTokenTemplateUrl, buildSetupUrl, provisionScopedUpdateToken } from './install.mjs';

describe('buildSetupUrl', () => {
	it('appends the encoded setup token to the /setup path', () => {
		expect(buildSetupUrl('https://my-site.workers.dev/', 'tok_abc-123')).toBe(
			'https://my-site.workers.dev/setup?token=tok_abc-123'
		);
		expect(buildSetupUrl('https://my-site.workers.dev', '')).toBe('https://my-site.workers.dev/setup');
	});
});

describe('buildCloudflareTokenTemplateUrl', () => {
	it('builds an official pre-filled Cloudflare account token template URL', () => {
		const url = new URL(buildCloudflareTokenTemplateUrl('my-site'));
		expect(url.origin).toBe('https://dash.cloudflare.com');
		expect(url.searchParams.get('to')).toBe('/:account/api-tokens');
		expect(url.searchParams.get('name')).toBe('LightFrame Updates (my-site)');
		expect(JSON.parse(url.searchParams.get('permissionGroupKeys') ?? '[]')).toEqual([
			{ key: 'workers_scripts', type: 'edit' },
			{ key: 'd1', type: 'edit' }
		]);
	});
});

describe('provisionScopedUpdateToken', () => {
	const accountId = '4fbe21cb1985930fcedf8382b4f73b54';

	it('creates a least-privilege account token when the caller token allows it', async () => {
		const calls = [];
		const fetcher = async (url, init) => {
			calls.push({ url, method: init?.method, body: init?.body ? JSON.parse(init.body) : null });
			if (url.endsWith(`/accounts/${accountId}/tokens/permission_groups`)) {
				return new Response(
					JSON.stringify({
						success: true,
						result: [
							{ id: 'grp-workers-read', name: 'Workers Scripts Read', scopes: ['com.cloudflare.api.account'] },
							{ id: 'grp-workers-write', name: 'Workers Scripts Write', scopes: ['com.cloudflare.api.account'] },
							{ id: 'grp-d1-write', name: 'D1 Write', scopes: ['com.cloudflare.api.account'] }
						]
					}),
					{ status: 200 }
				);
			}
			if (url.endsWith(`/accounts/${accountId}/tokens`)) {
				return new Response(JSON.stringify({ success: true, result: { value: 'cfat_created_token' } }), { status: 200 });
			}
			return new Response(JSON.stringify({ success: false }), { status: 404 });
		};

		const created = await provisionScopedUpdateToken({
			apiToken: 'caller-token',
			accountId,
			workerName: 'my-site',
			fetcher
		});

		expect(created).toBe('cfat_created_token');
		expect(calls).toHaveLength(2);
		expect(calls[1].body).toEqual({
			name: 'LightFrame Updates (my-site)',
			policies: [
				{
					effect: 'allow',
					resources: { [`com.cloudflare.api.account.${accountId}`]: '*' },
					permission_groups: [{ id: 'grp-workers-write' }, { id: 'grp-d1-write' }]
				}
			]
		});
	});

	it('falls back cleanly to user token endpoint when account token endpoint returns 403', async () => {
		const fetcher = async (url) => {
			if (url.includes('/accounts/')) {
				return new Response(JSON.stringify({ success: false }), { status: 403 });
			}
			if (url.endsWith('/user/tokens/permission_groups')) {
				return new Response(
					JSON.stringify({
						success: true,
						result: [
							{ id: 'u-workers', name: 'Workers Scripts Edit', scopes: ['com.cloudflare.api.account'] },
							{ id: 'u-d1', name: 'D1 Edit', scopes: ['com.cloudflare.api.account'] }
						]
					}),
					{ status: 200 }
				);
			}
			if (url.endsWith('/user/tokens')) {
				return new Response(JSON.stringify({ success: true, result: { value: 'user_created_token' } }), { status: 200 });
			}
			return new Response(JSON.stringify({ success: false }), { status: 404 });
		};

		const created = await provisionScopedUpdateToken({
			apiToken: 'user-caller-token',
			accountId,
			workerName: 'my-site',
			fetcher
		});

		expect(created).toBe('user_created_token');
	});

	it('returns null without throwing when Cloudflare denies token creation', async () => {
		const fetcher = async () => new Response(JSON.stringify({ success: false }), { status: 403 });
		const created = await provisionScopedUpdateToken({
			apiToken: 'limited-token',
			accountId,
			workerName: 'my-site',
			fetcher
		});
		expect(created).toBeNull();
	});
});
