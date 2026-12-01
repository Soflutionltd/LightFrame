import { describe, expect, it } from 'vitest';
import { assertPublicHttpsUrl, downloadPublicFile } from './public-fetch.js';

const signal = new AbortController().signal;
const refused = (address: string) => expect(assertPublicHttpsUrl(new URL(address), signal)).rejects.toBeInstanceOf(TypeError);

describe('assertPublicHttpsUrl', () => {
	it('refuse tout ce qui n’est pas HTTPS', async () => {
		await refused('http://exemple.org/image.png');
		await refused('ftp://exemple.org/image.png');
		await refused('file:///etc/passwd');
	});

	it('refuse une adresse qui porte des identifiants', async () => {
		await refused('https://compte:secret@exemple.org/image.png');
	});

	it('refuse la machine elle-même et les réseaux privés, sans appel réseau', async () => {
		await refused('https://localhost/image.png');
		await refused('https://127.0.0.1/image.png');
		await refused('https://10.0.0.8/image.png');
		await refused('https://192.168.1.20/image.png');
		await refused('https://169.254.169.254/latest/meta-data');
		await refused('https://[::1]/image.png');
	});

	it('accepte une adresse IP publique écrite en clair', async () => {
		await expect(assertPublicHttpsUrl(new URL('https://1.1.1.1/image.png'), signal)).resolves.toBeUndefined();
	});
});

describe('downloadPublicFile', () => {
	it('refuse avant tout téléchargement une adresse non publique', async () => {
		await expect(downloadPublicFile('http://exemple.org/image.png', 1024)).rejects.toBeInstanceOf(TypeError);
		await expect(downloadPublicFile('https://127.0.0.1/image.png', 1024)).rejects.toBeInstanceOf(TypeError);
	});
});
