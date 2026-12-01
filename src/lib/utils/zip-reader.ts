/**
 * LIGHTFRAME — Lecture d'une archive ZIP sans compression, dans le navigateur.
 *
 * Les sauvegardes téléchargées sont des ZIP « stockés » (les images et vidéos sont déjà
 * compressées) : chaque entrée est une tranche du fichier, lue sans rien charger en mémoire.
 * Le format ZIP64 est géré, pour les archives de plus de 4 Go.
 */

export class ZipFormatError extends Error {
	constructor(readonly code: 'not_zip' | 'compressed') {
		super(`Archive illisible : ${code}`);
	}
}

export interface ZipEntry {
	name: string;
	size: number;
	/** Contenu de l'entrée ; l'emplacement exact est lu au moment de l'appel. */
	blob(): Promise<Blob>;
}

const END_SIGNATURE = 0x06054b50;
const ZIP64_LOCATOR = 0x07064b50;
const ZIP64_END = 0x06064b50;
const CENTRAL_ENTRY = 0x02014b50;
const LOCAL_ENTRY = 0x04034b50;
const U32_MAX = 0xffffffff;
/** Fin d'archive : 22 octets, plus un commentaire d'au plus 65 535 octets. */
const END_SEARCH = 22 + 0xffff;

async function view(file: Blob, start: number, length: number): Promise<DataView> {
	return new DataView(await file.slice(start, start + length).arrayBuffer());
}

function uint64(data: DataView, offset: number): number {
	const value = data.getBigUint64(offset, true);
	if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new ZipFormatError('not_zip');
	return Number(value);
}

/** Entrées d'une archive ZIP stockée ; lève `ZipFormatError` si le fichier n'en est pas une. */
export async function readZipEntries(file: Blob): Promise<ZipEntry[]> {
	const tailStart = Math.max(0, file.size - END_SEARCH);
	const tail = await view(file, tailStart, file.size - tailStart);
	let end = -1;
	for (let offset = tail.byteLength - 22; offset >= 0; offset -= 1) {
		if (tail.getUint32(offset, true) === END_SIGNATURE) {
			end = offset;
			break;
		}
	}
	if (end < 0) throw new ZipFormatError('not_zip');

	let count = tail.getUint16(end + 10, true);
	let directorySize = tail.getUint32(end + 12, true);
	let directoryStart = tail.getUint32(end + 16, true);
	if (count === 0xffff || directorySize === U32_MAX || directoryStart === U32_MAX) {
		const locatorAt = end - 20;
		if (locatorAt < 0 || tail.getUint32(locatorAt, true) !== ZIP64_LOCATOR) throw new ZipFormatError('not_zip');
		const record = await view(file, uint64(tail, locatorAt + 8), 56);
		if (record.getUint32(0, true) !== ZIP64_END) throw new ZipFormatError('not_zip');
		count = uint64(record, 32);
		directorySize = uint64(record, 40);
		directoryStart = uint64(record, 48);
	}

	const directory = await view(file, directoryStart, directorySize);
	const decoder = new TextDecoder();
	const entries: ZipEntry[] = [];
	let offset = 0;
	for (let index = 0; index < count; index += 1) {
		if (offset + 46 > directory.byteLength || directory.getUint32(offset, true) !== CENTRAL_ENTRY) throw new ZipFormatError('not_zip');
		const method = directory.getUint16(offset + 10, true);
		let packed = directory.getUint32(offset + 20, true);
		let size = directory.getUint32(offset + 24, true);
		const nameLength = directory.getUint16(offset + 28, true);
		const extraLength = directory.getUint16(offset + 30, true);
		const commentLength = directory.getUint16(offset + 32, true);
		let localStart = directory.getUint32(offset + 42, true);
		const name = decoder.decode(new Uint8Array(directory.buffer, directory.byteOffset + offset + 46, nameLength));

		// Champ ZIP64 : ne contient que les valeurs qui débordent, dans cet ordre.
		let extra = offset + 46 + nameLength;
		const extraEnd = extra + extraLength;
		while (extra + 4 <= extraEnd) {
			const id = directory.getUint16(extra, true);
			const length = directory.getUint16(extra + 2, true);
			if (id === 0x0001) {
				let cursor = extra + 4;
				if (size === U32_MAX) {
					size = uint64(directory, cursor);
					cursor += 8;
				}
				if (packed === U32_MAX) {
					packed = uint64(directory, cursor);
					cursor += 8;
				}
				if (localStart === U32_MAX) localStart = uint64(directory, cursor);
			}
			extra += 4 + length;
		}
		offset = extraEnd + commentLength;

		if (name.endsWith('/')) continue;
		if (method !== 0 || packed !== size) throw new ZipFormatError('compressed');
		const start = localStart;
		const length = size;
		entries.push({
			name,
			size,
			async blob() {
				const local = await view(file, start, 30);
				if (local.byteLength < 30 || local.getUint32(0, true) !== LOCAL_ENTRY) throw new ZipFormatError('not_zip');
				const dataStart = start + 30 + local.getUint16(26, true) + local.getUint16(28, true);
				return file.slice(dataStart, dataStart + length);
			}
		});
	}
	return entries;
}
