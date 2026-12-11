/**
 * LIGHTFRAME — Outils MCP : médiathèque.
 */
import * as z from 'zod';
import { detectMediaType } from '#lib/db/media-type.js';
import { getServerD1, getServerStorage, hasR2 } from '#lib/db/server.js';
import { FolderRefused, createFolder, deleteFolder, folderPath, listFolders, moveMedia, renameFolder } from '#lib/server/media-folders.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { downloadPublicFile } from './public-fetch.js';
import {
	ADDITIVE_WRITE,
	LIVE_WRITE,
	READ_ONLY,
	approvalIdSchema,
	awaitingApproval,
	defineTool,
	eventOf,
	failure,
	liveWriteDone,
	offsetSchema,
	pageOf,
	success
} from './shared.js';

const MAX_IMPORT_BYTES = 15 * 1024 * 1024;
const NO_STORAGE = 'The media library of this site is not available.';

const FOLDER_REFUSALS: Record<FolderRefused['reason'], string> = {
	name: 'A folder name has 1 to 80 characters.',
	duplicate: 'A folder already has this name at this place.',
	parent: 'No such parent folder in this site. Call media_list to read the folders.',
	depth: 'Folders nest 5 levels deep at most.',
	limit: 'This site has reached its maximum number of folders (500).',
	unknown: 'No such folder in this site. Call media_list to read the folders.',
	too_many: 'Move 200 files at most per call.'
};

const folderIdSchema = z.string().trim().min(1).max(64);

const altSchema = z.string().trim().max(300).describe('Text read by screen readers and search engines: what the image shows.');

const mediaList = defineTool(
	{
		name: 'media_list',
		title: 'List media',
		description:
			'Files of the media library of a site, 50 per page, most recent first, with their address, alternative text and folder, and the folders of the library. Pass folder_id to read one folder only.',
		inputSchema: z.object({
			site_id: z.string(),
			offset: offsetSchema,
			folder_id: folderIdSchema.optional().describe('Only the files stored directly in this folder.')
		}),
		annotations: READ_ONLY
	},
	async (caller, input) => {
		await requireSiteAccess(eventOf(caller), input.site_id, 'author');
		if (!hasR2()) return failure(NO_STORAGE);
		const db = getServerD1();
		const [all, folders] = await Promise.all([getServerStorage().list(input.site_id), db ? listFolders(db, input.site_id) : []]);
		if (input.folder_id && !folders.some((folder) => folder.id === input.folder_id)) return failure(FOLDER_REFUSALS.unknown);
		const items = input.folder_id ? all.filter((item) => item.folder_id === input.folder_id) : all;
		const { slice, next_offset } = pageOf(items, input.offset);
		return success({
			conclusion: `${items.length} file(s), ${items.filter((item) => item.type.startsWith('image/') && !item.alt_text).length} image(s) without alternative text, showing ${slice.length} from ${input.offset}. ${folders.length} folder(s).`,
			next_offset,
			folders: folders.map((folder) => ({ folder_id: folder.id, path: folderPath(folders, folder.id) })),
			media: slice.map((item) => ({
				media_id: item.id,
				url: item.url,
				name: item.original_name,
				type: item.type,
				size: item.size,
				alt_text: item.alt_text ?? '',
				folder: folderPath(folders, item.folder_id ?? null)
			}))
		});
	}
);

const mediaImport = defineTool(
	{
		name: 'media_import',
		title: 'Import an image from an address',
		description:
			'Downloads an image from a public https:// address into the media library of the site (15 MB at most) and returns its new address, to use in blocks or posts. The file is not shown anywhere until a block or a post uses it.',
		inputSchema: z.object({
			site_id: z.string(),
			url: z.string().trim().url().max(2000).describe('Public https:// address of the image.'),
			alt_text: altSchema.optional(),
			folder_id: folderIdSchema.optional().describe('Folder of the media library to store the image in, from media_list or media_folder_create.')
		}),
		annotations: ADDITIVE_WRITE
	},
	async (caller, input) => {
		await requireSiteAccess(eventOf(caller), input.site_id, 'author');
		if (!hasR2()) return failure(NO_STORAGE);
		const db = getServerD1();
		// Contrôlé avant le téléchargement : un dossier inconnu ne laisse pas d'image hors de sa place.
		if (input.folder_id && !(db && (await listFolders(db, input.site_id)).some((folder) => folder.id === input.folder_id))) {
			return failure(FOLDER_REFUSALS.unknown);
		}
		let file;
		try {
			file = await downloadPublicFile(input.url, MAX_IMPORT_BYTES);
		} catch (cause) {
			// Adresse refusée, serveur injoignable, fichier trop lourd, délai dépassé : l'assistant doit savoir pourquoi.
			if (cause instanceof TypeError || (cause instanceof DOMException && cause.name === 'TimeoutError')) {
				return failure(`The image could not be downloaded: ${cause instanceof TypeError ? cause.message : 'the server took too long'}.`);
			}
			throw cause;
		}
		// Le type est lu dans le contenu, jamais dans l'en-tête ni dans le nom annoncé.
		const detected = detectMediaType(file.bytes.subarray(0, 4096));
		if (!detected?.type.startsWith('image/')) return failure('This address does not serve an image the media library accepts.');
		// Nom d'origine gardé pour s'y retrouver dans la médiathèque ; le fichier stocké a son propre nom.
		const lastSegment = (file.url.pathname.split('/').pop() ?? '').replace(/%[0-9a-f]{2}/gi, '-').replace(/[^\w.-]+/g, '-').slice(0, 80);
		const name = /[a-z0-9]/i.test(lastSegment) ? lastSegment : `image.${detected.ext}`;
		const storage = getServerStorage();
		const record = await storage.upload(input.site_id, new File([file.bytes], name, { type: detected.type }));
		if (input.alt_text) await storage.updateAlt(record.id, input.alt_text);
		if (input.folder_id && db) await moveMedia(db, input.site_id, [record.id], input.folder_id);
		return success({
			conclusion: `Image imported into the media library (${Math.ceil(record.size / 1024)} KB).${input.alt_text ? '' : ' It has no alternative text yet: set one with media_set_alt.'}`,
			media_id: record.id,
			url: record.url,
			type: record.type
		});
	}
);

const mediaSetAlt = defineTool(
	{
		name: 'media_set_alt',
		title: 'Describe an image',
		description:
			'Sets the alternative text of a file of the media library. There is no draft: the public site uses it at once for every image block that has no text of its own.',
		inputSchema: z.object({ site_id: z.string(), media_id: z.string().describe('From media_list.'), alt_text: altSchema }),
		annotations: { ...LIVE_WRITE, destructiveHint: false }
	},
	async (caller, input) => {
		await requireSiteAccess(eventOf(caller), input.site_id, 'author');
		if (!hasR2()) return failure(NO_STORAGE);
		const storage = getServerStorage();
		// Le fichier doit appartenir au site sur lequel le compte a un rôle.
		const item = (await storage.list(input.site_id)).find((candidate) => candidate.id === input.media_id);
		if (!item) return failure('No such file in the media library of this site. Call media_list.');
		await storage.updateAlt(item.id, input.alt_text);
		return success({ conclusion: `Alternative text of "${item.original_name}" saved.`, media_id: item.id });
	}
);

const mediaFolderCreate = defineTool(
	{
		name: 'media_folder_create',
		title: 'Create a media folder',
		description:
			'Creates a folder in the media library of a site, at the top or inside another folder. Folders only sort the library: they change no address and nothing on the public site.',
		inputSchema: z.object({
			site_id: z.string(),
			name: z.string().trim().min(1).max(80),
			parent_id: folderIdSchema.optional().describe('Folder to create it in, from media_list. Omit for the top of the library.')
		}),
		annotations: ADDITIVE_WRITE
	},
	async (caller, input) => {
		await requireSiteAccess(eventOf(caller), input.site_id, 'author');
		const db = getServerD1();
		if (!hasR2() || !db) return failure(NO_STORAGE);
		try {
			const folder = await createFolder(db, input.site_id, input.name, input.parent_id ?? null);
			return success({
				conclusion: `Folder "${folderPath(await listFolders(db, input.site_id), folder.id)}" created.`,
				folder_id: folder.id
			});
		} catch (cause) {
			if (cause instanceof FolderRefused) return failure(FOLDER_REFUSALS[cause.reason]);
			throw cause;
		}
	}
);

const mediaMove = defineTool(
	{
		name: 'media_move',
		title: 'Move media files to a folder',
		description:
			'Stores files of the media library in a folder, or back at the top of the library. The address of a file does not change, so no page or post is affected.',
		inputSchema: z.object({
			site_id: z.string(),
			media_ids: z.array(z.string().min(1).max(64)).min(1).max(200).describe('From media_list.'),
			folder_id: folderIdSchema.nullable().describe('Destination folder, from media_list or media_folder_create. null: the top of the library.')
		}),
		annotations: { ...LIVE_WRITE, destructiveHint: false }
	},
	async (caller, input) => {
		await requireSiteAccess(eventOf(caller), input.site_id, 'author');
		const db = getServerD1();
		if (!hasR2() || !db) return failure(NO_STORAGE);
		try {
			const moved = await moveMedia(db, input.site_id, input.media_ids, input.folder_id);
			return success({ conclusion: `${moved} file(s) moved out of ${input.media_ids.length} asked.`, moved });
		} catch (cause) {
			if (cause instanceof FolderRefused) return failure(FOLDER_REFUSALS[cause.reason]);
			throw cause;
		}
	}
);

const mediaFolderRename = defineTool(
	{
		name: 'media_folder_rename',
		title: 'Rename a media folder',
		description: 'Renames a folder of the media library. The files keep their address: no page or post is affected.',
		inputSchema: z.object({
			site_id: z.string(),
			folder_id: folderIdSchema.describe('From media_list.'),
			name: z.string().trim().min(1).max(80)
		}),
		annotations: { ...LIVE_WRITE, destructiveHint: false }
	},
	async (caller, input) => {
		await requireSiteAccess(eventOf(caller), input.site_id, 'author');
		const db = getServerD1();
		if (!hasR2() || !db) return failure(NO_STORAGE);
		try {
			const folder = await renameFolder(db, input.site_id, input.folder_id, input.name);
			return success({ conclusion: `Folder renamed "${folderPath(await listFolders(db, input.site_id), folder.id)}".`, folder_id: folder.id });
		} catch (cause) {
			if (cause instanceof FolderRefused) return failure(FOLDER_REFUSALS[cause.reason]);
			throw cause;
		}
	}
);

const mediaFolderDelete = defineTool(
	{
		name: 'media_folder_delete',
		title: 'Delete a media folder',
		description:
			'Deletes a folder of the media library, never its files: the files and sub-folders it holds move up to its parent folder (or the top of the library). File addresses do not change.',
		inputSchema: z.object({
			site_id: z.string(),
			folder_id: folderIdSchema.describe('From media_list.')
		}),
		annotations: { ...LIVE_WRITE, destructiveHint: false }
	},
	async (caller, input) => {
		// Même rôle que la suppression depuis la médiathèque.
		await requireSiteAccess(eventOf(caller), input.site_id, 'editor');
		const db = getServerD1();
		if (!hasR2() || !db) return failure(NO_STORAGE);
		try {
			const folders = await listFolders(db, input.site_id);
			const name = folderPath(folders, input.folder_id);
			const { parentId } = await deleteFolder(db, input.site_id, input.folder_id);
			const destination = parentId ? `"${folderPath(folders, parentId)}"` : 'the top of the library';
			return success({ conclusion: `Folder "${name}" deleted. Its files and sub-folders are now in ${destination}.` });
		} catch (cause) {
			if (cause instanceof FolderRefused) return failure(FOLDER_REFUSALS[cause.reason]);
			throw cause;
		}
	}
);

const mediaDelete = defineTool(
	{
		name: 'media_delete',
		title: 'Delete a media file',
		description:
			'Permanently deletes a file from the site media library and storage. Cannot be undone and always requires user approval.',
		inputSchema: z.object({
			site_id: z.string(),
			media_id: z.string().trim().min(1).describe('Media id from media_list.'),
			approval_id: approvalIdSchema
		}),
		annotations: { ...LIVE_WRITE, destructiveHint: true }
	},
	async (caller, input) => {
		const { site } = await requireSiteAccess(eventOf(caller), input.site_id, 'editor');
		if (!hasR2()) return failure(NO_STORAGE);
		const storage = getServerStorage();
		const items = await storage.list(site.id);
		const target = items.find((item) => item.id === input.media_id);
		if (!target) return failure('Media file not found on this site. Call media_list first.');

		const displayName = target.original_name || target.filename;
		const summary = `Permanently delete the media file "${displayName}" (${target.url}). Any page referencing it will lose this asset.`;
		const pending = await awaitingApproval(caller, {
			tool: 'media_delete',
			siteId: site.id,
			request: { site_id: site.id, media_id: target.id, filename: target.filename },
			approvalId: input.approval_id,
			summary,
			details: { kind: 'media_delete', filename: displayName },
			always: true
		});
		if (pending) return pending;

		await storage.delete(target.id, target.filename);
		return liveWriteDone(
			caller,
			{ tool: 'media_delete', siteId: site.id, summary },
			{ conclusion: `Media file "${displayName}" permanently deleted.`, media_id: target.id }
		);
	}
);

export const mediaTools = [mediaList, mediaImport, mediaSetAlt, mediaDelete, mediaFolderCreate, mediaMove, mediaFolderRename, mediaFolderDelete];
