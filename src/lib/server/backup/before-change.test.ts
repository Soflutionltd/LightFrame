import { afterEach, describe, expect, it, vi } from 'vitest';

const broken = () => Promise.reject(new Error('no such column: reason'));

vi.mock('./context.js', () => ({
	BackupUnavailableError: class extends Error {},
	backupContext: () => ({ dbs: { content: { prepare: () => ({ all: broken }) } } })
}));
vi.mock('./checkpoint.js', () => ({ takeCheckpoint: broken, protectFiles: broken }));
vi.mock('./runs.js', () => ({ recordFailedStart: broken }));

const { checkpointAllSites, checkpointBefore, mediaFileKeys, protectFilesBefore } = await import('./before-change');

afterEach(() => vi.restoreAllMocks());

describe('point de restauration avant un changement', () => {
	it("ne fait jamais échouer l'action, même quand la base refuse tout", async () => {
		const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
		await expect(checkpointBefore('site-aaa1', 'delete', 'user-1')).resolves.toBeNull();
		await expect(protectFilesBefore('site-aaa1', ['site-aaa1/a.png'], 'user-1')).resolves.toBeNull();
		await expect(checkpointAllSites('update', null)).resolves.toBeUndefined();
		expect(logged).toHaveBeenCalledTimes(3);
	});

	it("protège l'original d'un média et ses tailles réduites, rien hors du dossier du site", () => {
		const keys = mediaFileKeys('site-aaa1', {
			filename: 'site-aaa1/photo.jpg',
			variants: [
				{ width: 480, url: 'https://media.example.com/site-aaa1/photo-480.webp' },
				{ width: 960, url: 'https://media.example.com/site-aaa1/photo-960.webp' },
				{ width: 960, url: 'https://ailleurs.example.com/autre/photo.webp' }
			]
		});
		expect(keys).toEqual(['site-aaa1/photo.jpg', 'site-aaa1/photo-480.webp', 'site-aaa1/photo-960.webp']);
		expect(mediaFileKeys('site-aaa1', { filename: 'site-aaa1/doc.pdf', variants: null })).toEqual(['site-aaa1/doc.pdf']);
	});
});
