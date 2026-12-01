/**
 * LIGHTFRAME — Appels sortants vers une adresse fournie de l'extérieur (assistant IA, page lue).
 *
 * Une telle adresse ne doit jamais servir à atteindre autre chose qu'un site public. Un Worker ne
 * peut pas fixer une connexion sur une adresse déjà résolue, donc chaque adresse du nom est
 * contrôlée avant l'appel, et aucune redirection n'est suivie sans repasser le même contrôle.
 * Repris de SendGenius.
 */
import { isPublicRoutableHost } from '@better-auth/core/utils/host';

const DNS_RESOLVER_URL = 'https://cloudflare-dns.com/dns-query';
const DNS_TYPE_A = 1;
const DNS_TYPE_AAAA = 28;
const MAX_REDIRECTS = 3;
const DOWNLOAD_TIMEOUT_MS = 15_000;

type DnsAnswer = { type: number; data: string };

async function resolveAddresses(hostname: string, signal: AbortSignal): Promise<string[]> {
	const answersByType = await Promise.all(
		['A', 'AAAA'].map(async (recordType) => {
			const response = await fetch(`${DNS_RESOLVER_URL}?name=${encodeURIComponent(hostname)}&type=${recordType}`, {
				headers: { accept: 'application/dns-json' },
				signal
			});
			if (!response.ok) throw new TypeError('hostname could not be resolved');
			let body: { Answer?: DnsAnswer[] };
			try {
				body = await response.json();
			} catch {
				throw new TypeError('hostname could not be resolved');
			}
			return (body.Answer ?? [])
				.filter((answer) => answer.type === DNS_TYPE_A || answer.type === DNS_TYPE_AAAA)
				.map((answer) => answer.data);
		})
	);
	return answersByType.flat();
}

/** Lève une TypeError si l'adresse n'est pas une adresse HTTPS d'un site public. */
export async function assertPublicHttpsUrl(url: URL, signal: AbortSignal): Promise<void> {
	if (url.protocol !== 'https:') throw new TypeError('the address must use HTTPS');
	if (url.username || url.password) throw new TypeError('the address must not carry credentials');
	// Contrôlé à chaque redirection aussi : un site public se lit sur le port HTTPS habituel.
	if (url.port !== '' && url.port !== '443') throw new TypeError('only the standard HTTPS port is read');
	const hostname = url.hostname.replace(/^\[|\]$/g, '');
	if (!isPublicRoutableHost(hostname)) throw new TypeError('the host is not public');
	const isIpLiteral = hostname.includes(':') || /^[\d.]+$/.test(hostname);
	if (isIpLiteral) return;
	const addresses = await resolveAddresses(hostname, signal);
	if (addresses.length === 0) throw new TypeError('the hostname returned no DNS addresses');
	if (!addresses.every((address) => isPublicRoutableHost(address))) {
		throw new TypeError('the hostname must resolve only to public addresses');
	}
}

export interface DownloadedFile {
	bytes: Uint8Array<ArrayBuffer>;
	/** Adresse finale, après redirections. */
	url: URL;
	/** En-tête `content-type` de la réponse, s'il y en a un. */
	contentType: string | null;
}

/**
 * Télécharge un fichier public, borné en taille et en temps. Chaque redirection repasse le contrôle
 * d'adresse. Lève une TypeError dont le message peut être rendu tel quel à l'assistant.
 */
export async function downloadPublicFile(address: string, maxBytes: number): Promise<DownloadedFile> {
	const signal = AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS);
	let url = new URL(address);
	for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
		await assertPublicHttpsUrl(url, signal);
		const response = await fetch(url, { redirect: 'manual', signal });
		const location = response.headers.get('location');
		if (response.status >= 300 && response.status < 400 && location) {
			await response.body?.cancel();
			url = new URL(location, url);
			continue;
		}
		if (!response.ok || !response.body) throw new TypeError(`the server answered ${response.status}`);
		if (Number(response.headers.get('content-length') ?? 0) > maxBytes) {
			await response.body.cancel();
			throw new TypeError('the file is too large');
		}
		const chunks: Uint8Array[] = [];
		let received = 0;
		const reader = response.body.getReader();
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			received += value.byteLength;
			if (received > maxBytes) {
				await reader.cancel();
				throw new TypeError('the file is too large');
			}
			chunks.push(value);
		}
		const bytes = new Uint8Array(received);
		let offset = 0;
		for (const chunk of chunks) {
			bytes.set(chunk, offset);
			offset += chunk.byteLength;
		}
		return { bytes, url, contentType: response.headers.get('content-type') };
	}
	throw new TypeError('too many redirections');
}
