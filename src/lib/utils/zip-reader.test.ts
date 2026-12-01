import { downloadZip } from 'client-zip';
import { describe, expect, it } from 'vitest';
import { readZipEntries, ZipFormatError } from './zip-reader';

async function archive(files: Record<string, string>): Promise<Blob> {
	return downloadZip(Object.entries(files).map(([name, input]) => ({ name, input, lastModified: new Date('2026-11-18T10:00:00Z') }))).blob();
}

describe('lecture d’une archive ZIP stockée', () => {
	it('retrouve chaque entrée et son contenu exact', async () => {
		const files = {
			'manifest.json': '{"format":"lightframe-backup"}',
			'data/pages.json': '[{"id":"pg1","title":"Accueil é"}]',
			[`files/${'a'.repeat(32)}/photo-été.png`]: 'contenu binaire \u0000\u0001',
			'vide.txt': ''
		};
		const entries = await readZipEntries(await archive(files));
		expect(entries.map((entry) => entry.name)).toEqual(Object.keys(files));
		for (const entry of entries) {
			expect(await (await entry.blob()).text(), entry.name).toBe(files[entry.name as keyof typeof files]);
			expect(entry.size).toBe(new TextEncoder().encode(files[entry.name as keyof typeof files]).length);
		}
	});

	it('lit une archive de plusieurs milliers d’entrées', async () => {
		const files = Object.fromEntries(Array.from({ length: 3000 }, (_, index) => [`files/${index}.txt`, `fichier ${index}`]));
		const entries = await readZipEntries(await archive(files));
		expect(entries).toHaveLength(3000);
		expect(await (await entries[2999].blob()).text()).toBe('fichier 2999');
	});

	it('refuse un fichier qui n’est pas une archive', async () => {
		await expect(readZipEntries(new Blob(['pas une archive, juste du texte assez long pour dépasser vingt-deux octets']))).rejects.toMatchObject({ code: 'not_zip' });
		await expect(readZipEntries(new Blob(['court']))).rejects.toBeInstanceOf(ZipFormatError);
	});

	it('refuse une archive tronquée', async () => {
		const whole = await archive({ 'a.txt': 'aaaa', 'b.txt': 'bbbb' });
		await expect(readZipEntries(whole.slice(0, whole.size - 30))).rejects.toMatchObject({ code: 'not_zip' });
	});

	it('refuse une archive compressée, que cette lecture ne sait pas ouvrir', async () => {
		const whole = new Uint8Array(await (await archive({ 'a.txt': 'aaaa' })).arrayBuffer());
		// Méthode de compression de l'entrée centrale : 0 (stockée) remplacée par 8 (deflate).
		const signature = [0x50, 0x4b, 0x01, 0x02];
		const at = whole.findIndex((_, index) => signature.every((byte, step) => whole[index + step] === byte));
		whole[at + 10] = 8;
		await expect(readZipEntries(new Blob([whole]))).rejects.toMatchObject({ code: 'compressed' });
	});
});
