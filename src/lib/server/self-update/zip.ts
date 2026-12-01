/**
 * LIGHTFRAME — Lecture d'une archive ZIP en mémoire (mise à jour d'une instance auto-hébergée).
 *
 * Lecteur minimal : entrées stockées ou compressées en Deflate, sans ZIP64 ni chiffrement, ce que
 * produit la fabrication des versions (scripts/release/pack.mjs). La décompression passe par
 * `DecompressionStream`, natif dans les Workers : aucun code de décompression n'est embarqué.
 */

const END_OF_CENTRAL_DIRECTORY = 0x06054b50;
const CENTRAL_HEADER = 0x02014b50;
const LOCAL_HEADER = 0x04034b50;
const STORED = 0;
const DEFLATED = 8;

interface Entry {
	method: number;
	compressedSize: number;
	size: number;
	localOffset: number;
}

export class ZipArchive {
	readonly #bytes: Uint8Array<ArrayBuffer>;
	readonly #view: DataView;
	readonly #entries = new Map<string, Entry>();

	constructor(buffer: ArrayBuffer) {
		this.#bytes = new Uint8Array(buffer);
		this.#view = new DataView(buffer);

		// La fin du répertoire central est dans les derniers octets (22 + commentaire d'au plus 65 535).
		let end = -1;
		for (let offset = buffer.byteLength - 22; offset >= Math.max(0, buffer.byteLength - 65_557); offset -= 1) {
			if (this.#view.getUint32(offset, true) === END_OF_CENTRAL_DIRECTORY) {
				end = offset;
				break;
			}
		}
		if (end === -1) throw new Error('Archive ZIP illisible : fin du répertoire introuvable.');

		const count = this.#view.getUint16(end + 10, true);
		let offset = this.#view.getUint32(end + 16, true);
		const decoder = new TextDecoder();
		for (let index = 0; index < count; index += 1) {
			if (this.#view.getUint32(offset, true) !== CENTRAL_HEADER) throw new Error('Archive ZIP illisible : répertoire corrompu.');
			const nameLength = this.#view.getUint16(offset + 28, true);
			const name = decoder.decode(this.#bytes.subarray(offset + 46, offset + 46 + nameLength));
			if (!name.endsWith('/')) {
				this.#entries.set(name, {
					method: this.#view.getUint16(offset + 10, true),
					compressedSize: this.#view.getUint32(offset + 20, true),
					size: this.#view.getUint32(offset + 24, true),
					localOffset: this.#view.getUint32(offset + 42, true)
				});
			}
			offset += 46 + nameLength + this.#view.getUint16(offset + 30, true) + this.#view.getUint16(offset + 32, true);
		}
	}

	has(name: string): boolean {
		return this.#entries.has(name);
	}

	names(): string[] {
		return [...this.#entries.keys()];
	}

	/** Contenu d'un fichier de l'archive ; lève s'il est absent ou d'une taille inattendue. */
	async read(name: string): Promise<Uint8Array<ArrayBuffer>> {
		const entry = this.#entries.get(name);
		if (!entry) throw new Error(`Archive ZIP : fichier absent (${name}).`);
		if (this.#view.getUint32(entry.localOffset, true) !== LOCAL_HEADER) throw new Error(`Archive ZIP : en-tête corrompu (${name}).`);

		const start =
			entry.localOffset + 30 + this.#view.getUint16(entry.localOffset + 26, true) + this.#view.getUint16(entry.localOffset + 28, true);
		const raw = this.#bytes.slice(start, start + entry.compressedSize);
		if (entry.method === STORED) return raw;
		if (entry.method !== DEFLATED) throw new Error(`Archive ZIP : compression non gérée (${name}, méthode ${entry.method}).`);

		const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
		const content = new Uint8Array(await new Response(stream).arrayBuffer());
		if (content.byteLength !== entry.size) throw new Error(`Archive ZIP : taille inattendue (${name}).`);
		return content;
	}

	async text(name: string): Promise<string> {
		return new TextDecoder().decode(await this.read(name));
	}
}
