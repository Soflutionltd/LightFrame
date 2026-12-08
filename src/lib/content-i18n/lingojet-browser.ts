/**
 * LIGHTFRAME — Lingojet dans le navigateur de l'administrateur : la file de traduction du site,
 * traduite sur l'appareil, lot après lot, tant que la page Traductions reste ouverte.
 *
 * Le moteur (WebAssembly, dans des Web Workers) est chargé à la demande, depuis les fichiers que le
 * build publie à part (voir `lingojetAssets` dans vite.config.ts) : il n'entre dans le bundle
 * d'aucune page. L'état du travail est la file côté serveur : un onglet fermé en cours de route ne
 * perd rien, le passage suivant reprend où celui-ci s'est arrêté.
 */
import type { Progress, Translator, TranslatorOptions } from 'lingojet';
import { htmlToMarked, markedPieces, markedToHtml } from './marks.js';
import { isValidMarked } from './rich.js';

/**
 * D'où le navigateur télécharge les modèles de traduction (22 à 45 Mo par sens, gardés dans son
 * cache) : le miroir de Lingojet. Une copie avec les mêmes chemins, servie par exemple depuis le R2
 * du site, se branche ici.
 */
export const LINGOJET_MODELS_URL = 'https://lingojet-models.soflution.com';

/** Ce que la page utilise du paquet `lingojet`. */
export interface LingojetEngine {
	supported(): boolean;
	createTranslator(options: TranslatorOptions): Promise<Translator>;
}

/** Charge le moteur, à la demande. */
export function loadLingojet(): Promise<LingojetEngine> {
	return import(/* @vite-ignore */ `${__LF_LINGOJET_BASE__}/src/index.js`) as Promise<LingojetEngine>;
}

export interface BatchItem {
	key: string;
	format: 'plain' | 'marked';
	text: string;
	hash: string;
}

const unescape = (text: string) => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Texte à repères dont le moteur a perdu ou déplacé les repères : chaque morceau de texte est traduit seul, les repères d'origine reviennent autour. */
async function translatePieces(translator: Pick<Translator, 'translateTexts'>, text: string): Promise<string | null> {
	const pieces = markedPieces(text).map((piece) => {
		const [, lead, core, trail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(piece.text) ?? ['', '', piece.text, ''];
		return { ...piece, lead, core, trail };
	});
	const translated = await translator.translateTexts(pieces.filter((piece) => piece.translate).map((piece) => unescape(piece.core)));
	let next = 0;
	const rebuilt = pieces.map((piece) => (piece.translate ? `${piece.lead}${escape((translated[next++] ?? '').trim())}${piece.trail}` : piece.text)).join('');
	return isValidMarked(text, rebuilt) ? rebuilt : null;
}

/** Traduit un lot ; null pour un texte que le moteur n'a pas su rendre (vide, repères perdus). */
export async function translateItems(translator: Pick<Translator, 'translateTexts' | 'translateHtml'>, items: BatchItem[]): Promise<Array<string | null>> {
	const values: Array<string | null> = items.map(() => null);
	const plain = items.map((item, index) => ({ item, index })).filter((entry) => entry.item.format === 'plain');
	const marked = items.map((item, index) => ({ item, index })).filter((entry) => entry.item.format === 'marked');
	if (plain.length > 0) {
		const out = await translator.translateTexts(plain.map((entry) => entry.item.text));
		plain.forEach((entry, position) => {
			values[entry.index] = out[position]?.trim() || null;
		});
	}
	if (marked.length > 0) {
		const out = await translator.translateHtml(marked.map((entry) => markedToHtml(entry.item.text)));
		for (const [position, entry] of marked.entries()) {
			const back = htmlToMarked(out[position] ?? '')?.trim();
			values[entry.index] = back && isValidMarked(entry.item.text, back) ? back : await translatePieces(translator, entry.item.text);
		}
	}
	return values;
}

export type RunPhase = 'preparing' | 'loading' | 'translating' | 'done' | 'stopped' | 'unsupported' | 'error';

export interface RunState {
	phase: RunPhase;
	/** Textes traduits et rangés pendant ce passage. */
	translated: number;
	/** Textes dont la traduction a été écartée (ils gardent la langue principale). */
	rejected: number;
	/** Contenus encore en file. */
	waiting: number;
	/** Téléchargement d'un modèle : fichier en cours, nombre de fichiers, avancement de 0 à 100. */
	download: { index: number; count: number; percent: number } | null;
	error: string;
}

export interface RunOptions {
	siteId: string;
	engine: LingojetEngine;
	/** Arrêt demandé : bouton, page quittée, onglet fermé. */
	signal: AbortSignal;
	onState(state: RunState): void;
	fetcher?: typeof fetch;
}

interface BatchAnswer {
	batch: { type: string; id: string; source: string; target: string; items: BatchItem[] } | null;
	waiting: number;
}

interface ResultAnswer {
	stored: number;
	rejected: string[];
	skipped: number;
}

/** Textes écartés rappelés au serveur au plus (BROWSER_BATCH.excluded côté serveur) : au-delà, le passage s'arrête. */
const MAX_TRIED = 400;
/** Lots de suite dont rien n'a été rangé ni écarté : la file ne bouge plus, le passage s'arrête. */
const MAX_IDLE = 3;

/** Traduit la file du site jusqu'à ce qu'elle soit vide, ou jusqu'à l'arrêt. Ne lève jamais : l'issue est dans le dernier état. */
export async function runBrowserQueue(options: RunOptions): Promise<RunState> {
	const { siteId, engine, signal, onState } = options;
	const fetcher = options.fetcher ?? fetch;
	const state: RunState = { phase: 'preparing', translated: 0, rejected: 0, waiting: 0, download: null, error: '' };
	const emit = (patch: Partial<RunState>): RunState => {
		Object.assign(state, patch);
		onState({ ...state });
		return { ...state };
	};
	if (!engine.supported()) return emit({ phase: 'unsupported' });

	const post = async <T>(route: string, body: unknown): Promise<T> => {
		const response = await fetcher(`/api/sites/${encodeURIComponent(siteId)}/translations/${route}`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body),
			signal
		});
		if (!response.ok) {
			await response.body?.cancel();
			throw new Error(`HTTP ${response.status}`);
		}
		return (await response.json()) as T;
	};

	let translator: Translator | null = null;
	// Un arrêt libère tout de suite les Web Workers et les modèles ; les appels en cours échouent alors.
	const release = () => {
		translator?.dispose();
		translator = null;
	};
	signal.addEventListener('abort', release, { once: true });
	const tried: string[] = [];
	let pair = '';
	let idle = 0;
	emit({});
	try {
		for (;;) {
			signal.throwIfAborted();
			const answer = await post<BatchAnswer>('browser-batch', { prefer: pair ? pair.split('>')[1] : undefined, tried });
			emit({ waiting: answer.waiting });
			const batch = answer.batch;
			if (!batch) return emit({ phase: 'done', download: null });
			if (!translator || pair !== `${batch.source}>${batch.target}`) {
				release();
				pair = '';
				emit({ phase: 'loading', download: null });
				const created = await engine.createTranslator({
					from: batch.source,
					to: batch.target,
					recordsUrl: `${LINGOJET_MODELS_URL}/records.json`,
					filesUrl: LINGOJET_MODELS_URL,
					onProgress: (progress: Progress) =>
						emit({ phase: 'loading', download: { index: progress.index, count: progress.count, percent: progress.total > 0 ? Math.round((progress.loaded / progress.total) * 100) : 0 } })
				});
				if (signal.aborted) {
					created.dispose();
					signal.throwIfAborted();
				}
				translator = created;
				pair = `${batch.source}>${batch.target}`;
			}
			emit({ phase: 'translating', download: null });
			const values = await translateItems(translator, batch.items);
			signal.throwIfAborted();
			const report = await post<ResultAnswer>('browser-result', {
				type: batch.type,
				id: batch.id,
				lang: batch.target,
				items: batch.items.map((item, index) => ({ key: item.key, hash: item.hash, value: values[index] }))
			});
			for (const key of report.rejected) tried.push(`${batch.type}:${batch.id}:${batch.target}:${key}`);
			emit({ translated: state.translated + report.stored, rejected: state.rejected + report.rejected.length });
			idle = report.stored === 0 && report.rejected.length === 0 ? idle + 1 : 0;
			if (tried.length > MAX_TRIED || idle >= MAX_IDLE) return emit({ phase: 'done' });
		}
	} catch (cause) {
		if (signal.aborted) return emit({ phase: 'stopped', download: null });
		return emit({ phase: 'error', download: null, error: cause instanceof Error ? cause.message : String(cause) });
	} finally {
		signal.removeEventListener('abort', release);
		release();
	}
}
