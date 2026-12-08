/**
 * LIGHTFRAME UPDATE RELAY — Lecteur ZIP minimal (STORED + DEFLATE via DecompressionStream).
 */

const END_OF_CENTRAL_DIRECTORY = 0x06054b50;
const CENTRAL_HEADER = 0x02014b50;
const LOCAL_HEADER = 0x04034b50;
const STORED = 0;
const DEFLATED = 8;

export class ZipArchive {
	/** @param {ArrayBuffer} buffer */
	constructor(buffer) {
		this._bytes = new Uint8Array(buffer);
		this._view = new DataView(buffer);
		/** @type {Map<string, { method: number, compressedSize: number, size: number, localOffset: number }>} */
		this._entries = new Map();

		let end = -1;
		for (let offset = buffer.byteLength - 22; offset >= Math.max(0, buffer.byteLength - 65_557); offset -= 1) {
			if (this._view.getUint32(offset, true) === END_OF_CENTRAL_DIRECTORY) {
				end = offset;
				break;
			}
		}
		if (end === -1) throw new Error('Archive ZIP illisible : fin du répertoire introuvable.');

		const count = this._view.getUint16(end + 10, true);
		let offset = this._view.getUint32(end + 16, true);
		const decoder = new TextDecoder();
		for (let index = 0; index < count; index += 1) {
			if (this._view.getUint32(offset, true) !== CENTRAL_HEADER) {
				throw new Error('Archive ZIP illisible : répertoire corrompu.');
			}
			const nameLength = this._view.getUint16(offset + 28, true);
			const name = decoder.decode(this._bytes.subarray(offset + 46, offset + 46 + nameLength));
			if (!name.endsWith('/')) {
				this._entries.set(name, {
					method: this._view.getUint16(offset + 10, true),
					compressedSize: this._view.getUint32(offset + 20, true),
					size: this._view.getUint32(offset + 24, true),
					localOffset: this._view.getUint32(offset + 42, true)
				});
			}
			offset += 46 + nameLength + this._view.getUint16(offset + 30, true) + this._view.getUint16(offset + 32, true);
		}
	}

	/** @param {string} name */
	has(name) {
		return this._entries.has(name);
	}

	/** @param {string} name @returns {Promise<Uint8Array>} */
	async read(name) {
		const entry = this._entries.get(name);
		if (!entry) throw new Error(`Archive ZIP : fichier absent (${name}).`);
		if (this._view.getUint32(entry.localOffset, true) !== LOCAL_HEADER) {
			throw new Error(`Archive ZIP : en-tête corrompu (${name}).`);
		}
		const start =
			entry.localOffset +
			30 +
			this._view.getUint16(entry.localOffset + 26, true) +
			this._view.getUint16(entry.localOffset + 28, true);
		const raw = this._bytes.slice(start, start + entry.compressedSize);
		if (entry.method === STORED) return raw;
		if (entry.method !== DEFLATED) {
			throw new Error(`Archive ZIP : compression non gérée (${name}, méthode ${entry.method}).`);
		}
		const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
		const content = new Uint8Array(await new Response(stream).arrayBuffer());
		if (content.byteLength !== entry.size) throw new Error(`Archive ZIP : taille inattendue (${name}).`);
		return content;
	}

	/** @param {string} name */
	async text(name) {
		return new TextDecoder().decode(await this.read(name));
	}
}
