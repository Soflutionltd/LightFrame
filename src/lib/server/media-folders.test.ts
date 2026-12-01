/**
 * Dossiers de la médiathèque, sur un vrai SQLite portant les migrations.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { memoryD1 } from '../../test/memory-d1';
import type { D1Like } from '#lib/db/d1-adapter.js';
import {
	FolderRefused,
	MAX_FOLDER_DEPTH,
	MAX_FOLDER_NAME,
	MAX_MOVED_AT_ONCE,
	createFolder,
	deleteFolder,
	folderPath,
	listFolders,
	moveMedia,
	renameFolder
} from './media-folders.js';

describe('dossiers de la médiathèque', () => {
	let db: ReturnType<typeof memoryD1>;
	const d1 = () => db as D1Like;

	const refusal = async (attempt: Promise<unknown>) => {
		const err = await attempt.then(
			() => null,
			(caught: unknown) => caught
		);
		return err instanceof FolderRefused ? err.reason : err;
	};

	const addMedia = (id: string, siteId = 'site-1') =>
		db.raw
			.prepare(`INSERT INTO media (id, site_id, filename, original_name, url, type, size) VALUES (?, ?, ?, ?, ?, 'image/webp', 10)`)
			.run(id, siteId, `${siteId}/${id}.webp`, `${id}.webp`, `/r2/${siteId}/${id}.webp`);

	const folderOf = (id: string) =>
		(db.raw.prepare('SELECT folder_id FROM media WHERE id = ?').get(id) as { folder_id: string | null }).folder_id;

	beforeEach(() => {
		db = memoryD1(['0001_init.sql', '0039_media_variants.sql', '0042_media_folders.sql']);
	});

	it('crée des dossiers emboîtés et rend leur chemin', async () => {
		const artists = await createFolder(d1(), 'site-1', '  Artistes  ', null);
		const shows = await createFolder(d1(), 'site-1', 'Expositions', artists.id);
		const folders = await listFolders(d1(), 'site-1');
		expect(folders.map((folder) => folder.name)).toEqual(['Artistes', 'Expositions']);
		expect(folderPath(folders, shows.id)).toBe('Artistes / Expositions');
		expect(folderPath(folders, null)).toBe('');
	});

	it('refuse un nom vide, trop long ou déjà pris au même endroit', async () => {
		const artists = await createFolder(d1(), 'site-1', 'Artistes', null);
		expect(await refusal(createFolder(d1(), 'site-1', '   ', null))).toBe('name');
		expect(await refusal(createFolder(d1(), 'site-1', 'x'.repeat(MAX_FOLDER_NAME + 1), null))).toBe('name');
		expect(await refusal(createFolder(d1(), 'site-1', 'artistes', null))).toBe('duplicate');
		// Le même nom reste libre ailleurs : dans un sous-dossier, ou sur un autre site.
		await createFolder(d1(), 'site-1', 'Artistes', artists.id);
		await createFolder(d1(), 'site-2', 'Artistes', null);
	});

	it('refuse un parent d’un autre site et un emboîtement trop profond', async () => {
		const other = await createFolder(d1(), 'site-2', 'Ailleurs', null);
		expect(await refusal(createFolder(d1(), 'site-1', 'Dedans', other.id))).toBe('parent');

		let parent: string | null = null;
		for (let level = 1; level <= MAX_FOLDER_DEPTH; level++) parent = (await createFolder(d1(), 'site-1', `Niveau ${level}`, parent)).id;
		expect(await refusal(createFolder(d1(), 'site-1', 'Trop profond', parent))).toBe('depth');
	});

	it('renomme un dossier sans prendre le nom d’un voisin', async () => {
		const artists = await createFolder(d1(), 'site-1', 'Artistes', null);
		await createFolder(d1(), 'site-1', 'Œuvres', null);
		expect((await renameFolder(d1(), 'site-1', artists.id, 'Peintres')).name).toBe('Peintres');
		expect(await refusal(renameFolder(d1(), 'site-1', artists.id, 'œuvres'))).toBe('duplicate');
		expect(await refusal(renameFolder(d1(), 'site-2', artists.id, 'Volé'))).toBe('unknown');
	});

	it('range des fichiers du site, et seulement ceux-là', async () => {
		const artists = await createFolder(d1(), 'site-1', 'Artistes', null);
		addMedia('m1');
		addMedia('m2');
		addMedia('autre', 'site-2');
		expect(await moveMedia(d1(), 'site-1', ['m1', 'm2', 'autre', 'm1'], artists.id)).toBe(2);
		expect(folderOf('m1')).toBe(artists.id);
		expect(folderOf('autre')).toBeNull();

		expect(await moveMedia(d1(), 'site-1', ['m1'], null)).toBe(1);
		expect(folderOf('m1')).toBeNull();
	});

	it('refuse de ranger dans un dossier d’un autre site, ou trop de fichiers d’un coup', async () => {
		const other = await createFolder(d1(), 'site-2', 'Ailleurs', null);
		addMedia('m1');
		expect(await refusal(moveMedia(d1(), 'site-1', ['m1'], other.id))).toBe('unknown');
		const many = Array.from({ length: MAX_MOVED_AT_ONCE + 1 }, (_, index) => `m${index}`);
		expect(await refusal(moveMedia(d1(), 'site-1', many, null))).toBe('too_many');
	});

	it('supprime le dossier seul : fichiers et sous-dossiers remontent d’un niveau', async () => {
		const artists = await createFolder(d1(), 'site-1', 'Artistes', null);
		const shows = await createFolder(d1(), 'site-1', 'Expositions', artists.id);
		const archive = await createFolder(d1(), 'site-1', 'Archives', shows.id);
		addMedia('m1');
		addMedia('m2');
		await moveMedia(d1(), 'site-1', ['m1'], shows.id);
		await moveMedia(d1(), 'site-1', ['m2'], archive.id);

		expect(await deleteFolder(d1(), 'site-1', shows.id)).toEqual({ parentId: artists.id });
		const folders = await listFolders(d1(), 'site-1');
		expect(folders.map((folder) => folder.id).sort()).toEqual([artists.id, archive.id].sort());
		expect(folders.find((folder) => folder.id === archive.id)?.parentId).toBe(artists.id);
		expect(folderOf('m1')).toBe(artists.id);
		expect(folderOf('m2')).toBe(archive.id);
		expect(db.raw.prepare('SELECT COUNT(*) AS n FROM media').get()).toEqual({ n: 2 });

		expect(await refusal(deleteFolder(d1(), 'site-1', shows.id))).toBe('unknown');
	});
});
