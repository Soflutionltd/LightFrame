import { isHttpError, isRedirect } from '@sveltejs/kit';
import { describe, expect, it, vi } from 'vitest';
import { archiveUrl } from '#lib/release/manifest.js';

const latestManifest = vi.fn();
vi.mock('#lib/server/updates.js', () => ({ latestManifest }));

const { GET } = await import('./+server.js');

async function outcome(): Promise<unknown> {
	try {
		return await GET({} as Parameters<typeof GET>[0]);
	} catch (thrown) {
		return thrown;
	}
}

describe('GET /download/latest', () => {
	it('redirige vers l’archive publiée sur GitHub', async () => {
		latestManifest.mockResolvedValue({ archive: { url: archiveUrl('1.6.0') } });
		const thrown = await outcome();
		expect(isRedirect(thrown)).toBe(true);
		expect(thrown).toMatchObject({ status: 302, location: archiveUrl('1.6.0') });
	});

	it('répond 503 quand le manifeste est illisible', async () => {
		latestManifest.mockRejectedValue(new Error('réponse 404'));
		const thrown = await outcome();
		expect(isHttpError(thrown, 503)).toBe(true);
	});
});
