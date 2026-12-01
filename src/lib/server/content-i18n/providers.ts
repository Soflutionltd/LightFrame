/**
 * LIGHTFRAME — Moteurs de traduction automatique, chacun gardé dans son offre gratuite.
 *
 *   workers-ai : modèle de Cloudflare, sur l'instance hébergée chez Cloudflare. Compté en
 *                « neurones » ; 10 000 gratuits par jour et par compte, plafond à 8 000.
 *   google     : Cloud Translation, avec la clé du client. 500 000 caractères gratuits par mois,
 *                plafond à 450 000.
 *   mymemory   : service public sans compte. 5 000 caractères par jour, 50 000 avec une adresse
 *                e-mail ; plafonds à 4 500 et 45 000.
 *
 * Avant chaque envoi, le coût estimé est comparé à ce qui reste : au-delà du plafond, rien ne part
 * et la traduction reprend à la période suivante.
 */
import { textHash } from '#lib/content-i18n/strings.js';

export type ProviderId = 'workers-ai' | 'google' | 'mymemory';

export interface TranslateBatch {
	texts: string[];
	/** `marked` : textes avec repères de mise en forme `<1>…</1>` et `<br/>` à garder tels quels. */
	format: 'plain' | 'marked';
	source: string;
	target: string;
}

export interface Provider {
	id: ProviderId;
	/** Compteur de consommation partagé : un compte, une clé, une adresse. */
	scope: string;
	/** Période du plafond (jour ou mois, en UTC). */
	period(now: Date): string;
	cap: number;
	/** Coût estimé d'un envoi, dans l'unité du plafond. */
	estimate(texts: string[]): number;
	/** Plus grand envoi accepté : nombre de textes et caractères au total. */
	maxBatch: { texts: number; chars: number };
	/** Plus long texte accepté en un envoi ; au-delà, le texte est découpé en phrases. */
	maxText: number;
	/** Le moteur sait garder les repères de mise en forme. */
	keepsMarks: boolean;
	translate(batch: TranslateBatch): Promise<{ texts: string[]; units: number }>;
}

export class ProviderError extends Error {
	constructor(
		readonly provider: ProviderId,
		readonly detail: string,
		/** Vrai quand le service dit lui-même que le quota du jour est épuisé. */
		readonly quota = false
	) {
		super(`${provider}: ${detail}`);
	}
}

const day = (now: Date) => now.toISOString().slice(0, 10);
const month = (now: Date) => now.toISOString().slice(0, 7);
const chars = (texts: string[]) => texts.reduce((sum, text) => sum + text.length, 0);

function languageName(code: string): string {
	return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code;
}

// ---------- Workers AI ----------

/** Modèle généraliste : garde les repères, le ton et les noms propres. Prix lus le 2026-11-18. */
export const WORKERS_AI_MODEL = '@cf/google/gemma-4-26b-a4b-it';
const NEURONS_PER_INPUT_TOKEN = 9091 / 1_000_000;
const NEURONS_PER_OUTPUT_TOKEN = 27273 / 1_000_000;
/** Consigne envoyée à chaque appel, comptée dans l'estimation. */
const PROMPT_OVERHEAD_TOKENS = 260;

type AIBinding = { run: (model: string, input: unknown) => Promise<unknown> };

function systemPrompt(batch: TranslateBatch): string {
	const rules = [
		`You translate website content from ${languageName(batch.source)} to ${languageName(batch.target)}.`,
		'Translate every item of the JSON array the user sends, keeping meaning, tone and register.',
		'Keep names of people, places, brands and artworks, numbers, prices, URLs and email addresses as they are.',
		'Never add explanations, quotes or notes. Never translate a word twice or skip one.'
	];
	if (batch.format === 'marked') {
		rules.push(
			'Items contain numbered markers such as <1>words</1> and line breaks <br/>. Keep every marker, with the same number, around the translated words it wraps, and add no other markup.',
			'The sequences &lt; &gt; &amp; stay exactly as they are.'
		);
	}
	rules.push('Answer with JSON only: {"t": [...]} with the translations in the same order and the same count as the input.');
	return rules.join('\n');
}

function readCompletion(output: unknown): { content: string; input: number; output: number } {
	const value = output as {
		choices?: Array<{ message?: { content?: unknown } }>;
		response?: unknown;
		usage?: { prompt_tokens?: number; completion_tokens?: number };
	} | null;
	const content = value?.choices?.[0]?.message?.content ?? value?.response;
	if (typeof content !== 'string' && (typeof content !== 'object' || content === null)) {
		throw new ProviderError('workers-ai', 'réponse vide');
	}
	return {
		content: typeof content === 'string' ? content : JSON.stringify(content),
		input: Number(value?.usage?.prompt_tokens ?? 0),
		output: Number(value?.usage?.completion_tokens ?? 0)
	};
}

function parseList(content: string, count: number): string[] {
	const start = content.indexOf('{');
	const end = content.lastIndexOf('}');
	if (start < 0 || end < start) throw new ProviderError('workers-ai', 'réponse sans JSON');
	let parsed: unknown;
	try {
		parsed = JSON.parse(content.slice(start, end + 1));
	} catch {
		throw new ProviderError('workers-ai', 'JSON illisible');
	}
	const list = (parsed as { t?: unknown }).t;
	if (!Array.isArray(list) || list.length !== count || !list.every((item) => typeof item === 'string')) {
		throw new ProviderError('workers-ai', 'nombre de traductions différent');
	}
	return list as string[];
}

export function workersAiProvider(ai: AIBinding): Provider {
	const tokens = (texts: string[]) => Math.ceil(chars(texts) / 3);
	return {
		id: 'workers-ai',
		scope: 'workers-ai',
		period: day,
		cap: 8_000,
		estimate: (texts) => {
			const input = tokens(texts) + PROMPT_OVERHEAD_TOKENS;
			return input * NEURONS_PER_INPUT_TOKEN + tokens(texts) * 1.3 * NEURONS_PER_OUTPUT_TOKEN;
		},
		maxBatch: { texts: 40, chars: 6_000 },
		maxText: 6_000,
		keepsMarks: true,
		async translate(batch) {
			const user = JSON.stringify(batch.texts);
			const output = await ai.run(WORKERS_AI_MODEL, {
				messages: [
					{ role: 'system', content: systemPrompt(batch) },
					{ role: 'user', content: user }
				],
				temperature: 0.2,
				max_completion_tokens: Math.min(8_000, Math.ceil(tokens(batch.texts) * 2) + 200),
				response_format: { type: 'json_object' }
			});
			const completion = readCompletion(output);
			const input = completion.input || tokens(batch.texts) + PROMPT_OVERHEAD_TOKENS;
			const out = completion.output || Math.ceil(completion.content.length / 3);
			return {
				texts: parseList(completion.content, batch.texts.length),
				units: input * NEURONS_PER_INPUT_TOKEN + out * NEURONS_PER_OUTPUT_TOKEN
			};
		}
	};
}

// ---------- Google Cloud Translation ----------

const GOOGLE_URL = 'https://translation.googleapis.com/language/translate/v2';

/** Repères de mise en forme vers des balises que Google laisse en place, et retour. */
function toGoogleHtml(text: string): string {
	return text.replace(/<(\d+)>/g, '<span class="lf$1">').replace(/<\/\d+>/g, '</span>').replace(/<br\/>/g, '<br>');
}

const ENTITIES: Record<string, string> = { quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

function fromGoogleHtml(html: string): string {
	return html
		.replace(/<span class="lf(\d+)">([\s\S]*?)<\/span>/g, '<$1>$2</$1>')
		.replace(/<br\s*\/?>/g, '<br/>')
		.replace(/&(quot|apos|nbsp|#39);/g, (_, name: string) => ENTITIES[name])
		.replace(/&#(\d+);/g, (_, code: string) => {
			const char = String.fromCodePoint(Number(code));
			return char === '<' ? '&lt;' : char === '>' ? '&gt;' : char === '&' ? '&amp;' : char;
		});
}

function decodeText(text: string): string {
	return text
		.replace(/&(quot|apos|nbsp|#39);/g, (_, name: string) => ENTITIES[name])
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&amp;/g, '&');
}

export function googleProvider(apiKey: string, fetcher: typeof fetch = fetch): Provider {
	return {
		id: 'google',
		scope: `google:${textHash(apiKey)}`,
		period: month,
		cap: 450_000,
		estimate: chars,
		maxBatch: { texts: 100, chars: 25_000 },
		maxText: 25_000,
		keepsMarks: true,
		async translate(batch) {
			const marked = batch.format === 'marked';
			const response = await fetcher(GOOGLE_URL, {
				method: 'POST',
				headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
				body: JSON.stringify({
					q: marked ? batch.texts.map(toGoogleHtml) : batch.texts,
					source: batch.source,
					target: batch.target,
					format: marked ? 'html' : 'text'
				})
			});
			if (!response.ok) {
				// Seule la raison codée de Google est lue, jamais son message : quota épuisé, ou clé refusée.
				const body = (await response.json().catch(() => null)) as { error?: { errors?: Array<{ reason?: unknown }>; status?: unknown } } | null;
				const reason = String(body?.error?.errors?.[0]?.reason ?? body?.error?.status ?? '');
				const quota = response.status === 429 || /limit|quota|exhausted/i.test(reason);
				throw new ProviderError('google', `HTTP ${response.status}${/^[\w.-]{1,60}$/.test(reason) ? ` ${reason}` : ''}`, quota);
			}
			const body = (await response.json()) as { data?: { translations?: Array<{ translatedText?: string }> } };
			const list = body.data?.translations?.map((entry) => entry.translatedText);
			if (!list || list.length !== batch.texts.length || !list.every((item): item is string => typeof item === 'string')) {
				throw new ProviderError('google', 'nombre de traductions différent');
			}
			return { texts: list.map(marked ? fromGoogleHtml : decodeText), units: chars(batch.texts) };
		}
	};
}

// ---------- MyMemory ----------

const MYMEMORY_URL = 'https://api.mymemory.translated.net/get';

export function myMemoryProvider(email: string, fetcher: typeof fetch = fetch): Provider {
	return {
		id: 'mymemory',
		scope: email ? `mymemory:${textHash(email.toLowerCase())}` : 'mymemory',
		period: day,
		cap: email ? 45_000 : 4_500,
		estimate: chars,
		maxBatch: { texts: 1, chars: 450 },
		maxText: 450,
		keepsMarks: false,
		async translate(batch) {
			const texts: string[] = [];
			for (const text of batch.texts) {
				const query = new URLSearchParams({ q: text, langpair: `${batch.source}|${batch.target}` });
				if (email) query.set('de', email);
				const response = await fetcher(`${MYMEMORY_URL}?${query}`);
				if (!response.ok) {
					await response.body?.cancel();
					throw new ProviderError('mymemory', `HTTP ${response.status}`, response.status === 429);
				}
				const body = (await response.json()) as { responseStatus?: number | string; quotaFinished?: boolean; responseData?: { translatedText?: unknown } };
				if (body.quotaFinished || Number(body.responseStatus) === 403) throw new ProviderError('mymemory', 'quota épuisé', true);
				const translated = body.responseData?.translatedText;
				if (Number(body.responseStatus) !== 200 || typeof translated !== 'string') {
					throw new ProviderError('mymemory', `statut ${String(body.responseStatus)}`);
				}
				texts.push(decodeText(translated));
			}
			return { texts, units: chars(batch.texts) };
		}
	};
}
