import { afterEach, describe, expect, it, vi } from 'vitest';
import { backupToFolder, cleanFolder, listFolderSnapshots, siteFolderName, uploadFromFolder } from './backup-folder';
import type { BackupFile } from './backup-format';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Dossier en mémoire, avec ce que l'API des dossiers du navigateur offre. */
class FakeDirectory {
	readonly kind = 'directory';
	readonly entries_ = new Map<string, FakeDirectory | FakeFileHandle>();
	constructor(readonly name: string) {}

	async getDirectoryHandle(name: string, options?: { create?: boolean }) {
		const found = this.entries_.get(name);
		if (found instanceof FakeDirectory) return found;
		if (found) throw new DOMException('fichier', 'TypeMismatchError');
		if (!options?.create) throw new DOMException('absent', 'NotFoundError');
		const created = new FakeDirectory(name);
		this.entries_.set(name, created);
		return created;
	}

	async getFileHandle(name: string, options?: { create?: boolean }) {
		const found = this.entries_.get(name);
		if (found instanceof FakeFileHandle) return found;
		if (found) throw new DOMException('dossier', 'TypeMismatchError');
		if (!options?.create) throw new DOMException('absent', 'NotFoundError');
		const created = new FakeFileHandle(name);
		this.entries_.set(name, created);
		return created;
	}

	async removeEntry(name: string) {
		if (!this.entries_.delete(name)) throw new DOMException('absent', 'NotFoundError');
	}

	async *entries(): AsyncIterableIterator<[string, FakeDirectory | FakeFileHandle]> {
		yield* [...this.entries_.entries()];
	}

	async queryPermission() {
		return 'granted';
	}
}

class FakeFileHandle {
	readonly kind = 'file';
	content = new Uint8Array();
	constructor(readonly name: string) {}

	async getFile() {
		return new File([this.content], this.name);
	}

	async createWritable() {
		const chunks: Uint8Array[] = [];
		const stream = new WritableStream<Uint8Array | string>({
			write: (chunk) => void chunks.push(typeof chunk === 'string' ? encoder.encode(chunk) : chunk),
			close: () => {
				const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
				const joined = new Uint8Array(total);
				let offset = 0;
				for (const chunk of chunks) joined.set(chunk, (offset += chunk.length) - chunk.length);
				this.content = joined;
			}
		});
		return Object.assign(stream, {
			write: async (data: string) => {
				const writer = stream.getWriter();
				await writer.write(data);
				writer.releaseLock();
			}
		});
	}
}

const etagOf = (content: string) => [...content].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 7).toString(16).padStart(32, '0');

/** Le site vu par le navigateur : manifeste, tables et fichiers, avec le compte des téléchargements. */
function fakeSite(contents: Record<string, string>) {
	const downloads: string[] = [];
	let stamp = 0;
	const files = (): BackupFile[] =>
		Object.entries(contents).map(([key, content]) => ({ key, size: content.length, etag: etagOf(content), contentType: 'image/png', originalName: key.split('/').pop() ?? key }));
	const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
		if (url.endsWith('/download/manifest')) {
			stamp += 1;
			const list = files();
			const manifest = {
				format: 'lightframe-backup',
				version: 2,
				snapshotId: `20261204T10000${stamp}Z-0000000${stamp}`,
				createdAt: new Date(Date.UTC(2026, 11, 4, 10, 0, stamp)).toISOString(),
				source: 'manual',
				site: { id: 'site-aaa1', slug: 'galerie', name: 'Galerie Exemple' },
				tables: { pages: 1 },
				files: list.length,
				bytes: list.reduce((sum, file) => sum + file.size, 0),
				missing: []
			};
			return Response.json({ manifest, files: list });
		}
		if (url.includes('/download/data/')) return new Response('[{"id":"pg1"}]');
		const fileKey = url.split('/download/file/')[1];
		if (fileKey) {
			const key = decodeURIComponent(fileKey);
			downloads.push(key);
			return key in contents ? new Response(contents[key]) : new Response('absent', { status: 404 });
		}
		if (url.endsWith('/finish')) return Response.json({ snapshotId: url.split('/upload/')[1].split('/')[0], siteName: 'Galerie Exemple', createdAt: '2026-12-04T10:00:00.000Z', body: init?.body });
		if (url.includes('/upload/')) return Response.json({ stored: true });
		return new Response('inconnu', { status: 404 });
	});
	vi.stubGlobal('fetch', fetcher);
	return { downloads, fetcher };
}

const BASE = '/app/sites/site-aaa1/backups';
const asRoot = (folder: FakeDirectory) => folder as unknown as FileSystemDirectoryHandle;

afterEach(() => vi.unstubAllGlobals());

describe('sauvegarde dans un dossier', () => {
	it('ne télécharge, après la première copie, que les fichiers nouveaux', async () => {
		const contents: Record<string, string> = { 'site-aaa1/a.png': 'image-a', 'site-aaa1/b.png': 'image-b' };
		const { downloads } = fakeSite(contents);
		const root = new FakeDirectory('Sauvegardes');

		expect(await backupToFolder(BASE, asRoot(root), 'galerie', () => {})).toMatchObject({ downloaded: 2, skipped: 0 });
		expect(await backupToFolder(BASE, asRoot(root), 'galerie', () => {})).toMatchObject({ downloaded: 0, skipped: 2 });
		contents['site-aaa1/c.png'] = 'image-c';
		expect(await backupToFolder(BASE, asRoot(root), 'galerie', () => {})).toMatchObject({ downloaded: 1, skipped: 2 });
		expect(downloads).toEqual(['site-aaa1/a.png', 'site-aaa1/b.png', 'site-aaa1/c.png']);
		expect(root.entries_.has(siteFolderName('galerie'))).toBe(true);
	});

	it('ne propose que les copies entières, de la plus récente à la plus ancienne', async () => {
		fakeSite({ 'site-aaa1/a.png': 'image-a' });
		const root = new FakeDirectory('Sauvegardes');
		const first = await backupToFolder(BASE, asRoot(root), 'galerie', () => {});
		const second = await backupToFolder(BASE, asRoot(root), 'galerie', () => {});
		// Une copie interrompue n'a pas de manifeste.
		const site = await root.getDirectoryHandle(siteFolderName('galerie'));
		const snapshots = await site.getDirectoryHandle('snapshots');
		await (await snapshots.getDirectoryHandle(second.snapshotId)).removeEntry('manifest.json');
		expect((await listFolderSnapshots(asRoot(root), 'galerie')).map((copy) => copy.snapshotId)).toEqual([first.snapshotId]);
	});

	it('le ménage garde les copies récentes et les fichiers qu’elles citent', async () => {
		const contents: Record<string, string> = { 'site-aaa1/a.png': 'image-a' };
		fakeSite(contents);
		const root = new FakeDirectory('Sauvegardes');
		await backupToFolder(BASE, asRoot(root), 'galerie', () => {});
		delete contents['site-aaa1/a.png'];
		contents['site-aaa1/b.png'] = 'image-b';
		const latest = await backupToFolder(BASE, asRoot(root), 'galerie', () => {});
		expect(await cleanFolder(asRoot(root), 'galerie', 1)).toEqual({ snapshots: 1, files: 1 });
		expect((await listFolderSnapshots(asRoot(root), 'galerie')).map((copy) => copy.snapshotId)).toEqual([latest.snapshotId]);
		const pool = await (await root.getDirectoryHandle(siteFolderName('galerie'))).getDirectoryHandle('files');
		expect([...pool.entries_.keys()]).toEqual([etagOf('image-b')]);
	});

	it('le ménage retire une copie interrompue plus ancienne que la dernière copie entière', async () => {
		fakeSite({ 'site-aaa1/a.png': 'image-a' });
		const root = new FakeDirectory('Sauvegardes');
		const first = await backupToFolder(BASE, asRoot(root), 'galerie', () => {});
		const latest = await backupToFolder(BASE, asRoot(root), 'galerie', () => {});
		const snapshots = await (await root.getDirectoryHandle(siteFolderName('galerie'))).getDirectoryHandle('snapshots');
		await (await snapshots.getDirectoryHandle(first.snapshotId)).removeEntry('manifest.json');
		expect(await cleanFolder(asRoot(root), 'galerie', 5)).toEqual({ snapshots: 1, files: 0 });
		expect([...snapshots.entries_.keys()]).toEqual([latest.snapshotId]);
	});

	it('envoie une copie du dossier au site : tables, liste, fichiers, puis le manifeste', async () => {
		const { fetcher } = fakeSite({ 'site-aaa1/a.png': 'image-a' });
		const root = new FakeDirectory('Sauvegardes');
		const copy = await backupToFolder(BASE, asRoot(root), 'galerie', () => {});
		fetcher.mockClear();
		const sent = await uploadFromFolder(BASE, asRoot(root), 'galerie', copy.snapshotId, () => {});
		const calls = fetcher.mock.calls.map(([url]) => String(url).replace(/\/upload\/[^/]+\//, '/upload/<id>/'));
		expect(calls).toEqual([
			`${BASE}/upload/<id>/files.json`,
			`${BASE}/upload/<id>/data/pages.json`,
			`${BASE}/upload/<id>/files/${etagOf('image-a')}/a.png`,
			`${BASE}/upload/<id>/finish`
		]);
		expect(sent.siteName).toBe('Galerie Exemple');
		const file = fetcher.mock.calls[2][1]?.body as File;
		expect(decoder.decode(new Uint8Array(await file.arrayBuffer()))).toBe('image-a');
	});
});
